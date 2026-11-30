import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common"
import {
	FeeRestrictionChoices,
	type FeeRestrictionValue,
	type Choice,
	type FeeTypeUsage,
	type Page,
	PayoutTypeChoices,
	type PayoutTypeValue,
} from "@repo/domain/types"
import { z } from "zod"

import { AuditService, cleared, type AuditContext } from "../audit"
import { parseBody, toPage, type Paging } from "../common"
import { DrizzleService, type FeeTypeRow } from "../database"
import { EVENTS_TAG, PublicSiteService } from "../public-site"

import { RecordsRepository } from "./records.repository"

const name = z.string().trim().min(1).max(30)
const code = z.string().trim().min(1).max(3)
const payout = z.enum(PayoutTypeChoices)
const restriction = z.enum(FeeRestrictionChoices)

const feeTypeFields = z.object({
	name,
	code,
	payout: payout.default(PayoutTypeChoices.CREDIT),
	restriction: restriction.default(FeeRestrictionChoices.NONE),
})
const feeTypeUpdate = z.object({
	name: name.optional(),
	code: code.optional(),
	payout: payout.optional(),
	restriction: restriction.optional(),
})

const values = (row: FeeTypeRow) => ({
	name: row.name,
	code: row.code,
	payout: row.payout,
	restriction: row.restriction,
})

const toFeeTypeUsage = ({
	feeType,
	eventFees,
}: {
	feeType: FeeTypeRow
	eventFees: number
}): FeeTypeUsage => ({
	id: feeType.id,
	name: feeType.name,
	code: feeType.code,
	payout: feeType.payout as PayoutTypeValue,
	restriction: feeType.restriction as FeeRestrictionValue,
	eventFees,
})

/**
 * Fee types (Event Admin), moved here from Django. A fee type's name shows on the public
 * event pages, so changes clear the public site's cached events.
 */
@Injectable()
export class FeeTypesService {
	constructor(
		@Inject(DrizzleService) private readonly drizzle: DrizzleService,
		@Inject(RecordsRepository) private readonly repository: RecordsRepository,
		@Inject(AuditService) private readonly audit: AuditService,
		@Inject(PublicSiteService) private readonly publicSite: PublicSiteService,
	) {}

	async list(
		filter: { q?: string; payout?: string; restriction?: string },
		paging: Paging,
	): Promise<Page<FeeTypeUsage>> {
		const { rows, total } = await this.repository.feeTypes(filter, paging)
		return toPage(rows.map(toFeeTypeUsage), total, paging)
	}

	async get(feeTypeId: number): Promise<FeeTypeUsage> {
		const found = await this.repository.findFeeType(feeTypeId)
		if (!found) throw new NotFoundException(`Fee type ${feeTypeId} not found`)
		return toFeeTypeUsage(found)
	}

	/** Every fee type, for select inputs. */
	async choices(): Promise<Choice[]> {
		return this.repository.feeTypeChoices()
	}

	async create(body: unknown, context: AuditContext): Promise<FeeTypeUsage> {
		const fields = parseBody(feeTypeFields, body)
		const feeTypeId = await this.drizzle.db.transaction(async (tx) => {
			if (await this.repository.feeTypeNamed(tx, fields.name)) {
				throw new ConflictException(`A fee type named ${fields.name} already exists`)
			}
			const feeTypeId = await this.repository.insertFeeType(tx, fields)
			await this.audit.record(tx, context, {
				operation: "fee-type.create",
				entityType: "fee_type",
				entityId: feeTypeId,
				before: {},
				after: fields,
			})
			return feeTypeId
		})
		return this.get(feeTypeId)
	}

	async update(feeTypeId: number, body: unknown, context: AuditContext): Promise<FeeTypeUsage> {
		const changes = parseBody(feeTypeUpdate, body)
		const wrote = await this.drizzle.db.transaction(async (tx) => {
			const row = await this.repository.lockFeeType(tx, feeTypeId)
			if (!row) throw new NotFoundException(`Fee type ${feeTypeId} not found`)
			const before = values(row)
			const after = { ...before, ...changes }
			if (after.name !== before.name) {
				const other = await this.repository.feeTypeNamed(tx, after.name)
				if (other && other.id !== feeTypeId) {
					throw new ConflictException(`A fee type named ${after.name} already exists`)
				}
			}
			const wrote = await this.audit.record(tx, context, {
				operation: "fee-type.update",
				entityType: "fee_type",
				entityId: feeTypeId,
				before,
				after,
			})
			if (wrote) await this.repository.updateFeeType(tx, feeTypeId, after)
			return wrote
		})
		if (wrote) await this.publicSite.revalidate([EVENTS_TAG])
		return this.get(feeTypeId)
	}

	/** Deletes a fee type no event fee uses. */
	async delete(feeTypeId: number, context: AuditContext): Promise<void> {
		await this.drizzle.db.transaction(async (tx) => {
			const row = await this.repository.lockFeeType(tx, feeTypeId)
			if (!row) throw new NotFoundException(`Fee type ${feeTypeId} not found`)
			const uses = await this.repository.feeTypeUses(tx, feeTypeId)
			if (uses > 0) {
				throw new ConflictException(
					`${row.name} is used by ${uses} event fee${uses === 1 ? "" : "s"}; only unused fee types can be deleted`,
				)
			}
			const before = values(row)
			await this.repository.deleteFeeType(tx, feeTypeId)
			await this.audit.record(tx, context, {
				operation: "fee-type.delete",
				entityType: "fee_type",
				entityId: feeTypeId,
				before,
				after: cleared(before),
			})
		})
	}
}
