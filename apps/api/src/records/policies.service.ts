import { Inject, Injectable, NotFoundException } from "@nestjs/common"
import { type Page, POLICY_TYPES, type Policy, type PolicyTypeCode } from "@repo/domain/types"
import { z } from "zod"

import { AuditService, cleared, type AuditContext } from "../audit"
import { keepLineEndings, parseBody, toPage, type Paging } from "../common"
import { DrizzleService, type PolicyRow } from "../database"
import { PublicSiteService } from "../public-site"

import { RecordsRepository } from "./records.repository"

const policyType = z.enum(Object.keys(POLICY_TYPES) as [PolicyTypeCode, ...PolicyTypeCode[]])
const title = z.string().trim().min(1).max(120)
const description = z.string().trim().min(1)

const policyFields = z.object({ policyType, title, description })
const policyUpdate = z.object({
	policyType: policyType.optional(),
	title: title.optional(),
	description: description.optional(),
})

const toPolicy = (row: PolicyRow): Policy => ({
	id: row.id,
	policyType: row.policyType as PolicyTypeCode,
	title: row.title,
	description: row.description,
})

const values = (row: PolicyRow) => ({
	policyType: row.policyType,
	title: row.title,
	description: row.description,
})

const PUBLIC_TAGS = ["policies"]

/**
 * Policies, local rules, and FAQs shown on the public policies page (Club Admin), moved here
 * from Django. Django kept a history table for policies; the audit record replaces it.
 */
@Injectable()
export class PoliciesService {
	constructor(
		@Inject(DrizzleService) private readonly drizzle: DrizzleService,
		@Inject(RecordsRepository) private readonly repository: RecordsRepository,
		@Inject(AuditService) private readonly audit: AuditService,
		@Inject(PublicSiteService) private readonly publicSite: PublicSiteService,
	) {}

	async list(filter: { q?: string; type?: string }, paging: Paging): Promise<Page<Policy>> {
		const { rows, total } = await this.repository.policies(filter, paging)
		return toPage(rows.map(toPolicy), total, paging)
	}

	async get(policyId: number): Promise<Policy> {
		const row = await this.repository.policy(policyId)
		if (!row) throw new NotFoundException(`Policy ${policyId} not found`)
		return toPolicy(row)
	}

	async create(body: unknown, context: AuditContext): Promise<Policy> {
		const fields = parseBody(policyFields, body)
		const policyId = await this.drizzle.db.transaction(async (tx) => {
			const policyId = await this.repository.insertPolicy(tx, fields)
			await this.audit.record(tx, context, {
				operation: "policy.create",
				entityType: "policy",
				entityId: policyId,
				before: {},
				after: fields,
			})
			return policyId
		})
		await this.publicSite.revalidate(PUBLIC_TAGS)
		return this.get(policyId)
	}

	async update(policyId: number, body: unknown, context: AuditContext): Promise<Policy> {
		const changes = parseBody(policyUpdate, body)
		const wrote = await this.drizzle.db.transaction(async (tx) => {
			const row = await this.repository.lockPolicy(tx, policyId)
			if (!row) throw new NotFoundException(`Policy ${policyId} not found`)
			const before = values(row)
			const after = { ...before, ...changes }
			after.description = keepLineEndings(before.description, after.description)
			const wrote = await this.audit.record(tx, context, {
				operation: "policy.update",
				entityType: "policy",
				entityId: policyId,
				before,
				after,
			})
			if (wrote) await this.repository.updatePolicy(tx, policyId, after)
			return wrote
		})
		if (wrote) await this.publicSite.revalidate(PUBLIC_TAGS)
		return this.get(policyId)
	}

	async delete(policyId: number, context: AuditContext): Promise<void> {
		await this.drizzle.db.transaction(async (tx) => {
			const row = await this.repository.lockPolicy(tx, policyId)
			if (!row) throw new NotFoundException(`Policy ${policyId} not found`)
			const before = values(row)
			await this.repository.deletePolicy(tx, policyId)
			await this.audit.record(tx, context, {
				operation: "policy.delete",
				entityType: "policy",
				entityId: policyId,
				before,
				after: cleared(before),
			})
		})
		await this.publicSite.revalidate(PUBLIC_TAGS)
	}
}
