import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common"
import {
	type DirectPaymentMethod,
	DirectPaymentMethods,
	type EventDirectPayments,
} from "@repo/domain/types"
import { z } from "zod"

import { AuditService, type AuditContext } from "../audit"
import { fromMysqlDatetime, parseBody } from "../common"
import { DrizzleService, toDbString } from "../database"
import { EventsRepository } from "../events/events.repository"

import { DirectPaymentsRepository } from "./direct-payments.repository"

const createSchema = z.object({
	method: z.enum(DirectPaymentMethods),
	amount: z
		.number()
		.positive("Enter the amount")
		.max(99_999.99)
		.refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, "Use whole cents"),
	paidBy: z.string().trim().min(2, "Say who paid").max(100),
	note: z.string().trim().min(5, "Say what it was for").max(500),
})
const voidSchema = z.object({
	reason: z.string().trim().min(5, "Say why it is being voided").max(500),
})

const fullName = (first: string | null, last: string | null) =>
	`${first ?? ""} ${last ?? ""}`.trim()

/**
 * Money paid directly to the club or one of its people for an event (cash, a check, a Venmo), for
 * unusual situations check-in can't cover. An entry only documents the money, which the finance report counts. Mistakes are voided with a
 * reason and stay on the list.
 */
@Injectable()
export class DirectPaymentsService {
	constructor(
		@Inject(DirectPaymentsRepository) private readonly repository: DirectPaymentsRepository,
		@Inject(EventsRepository) private readonly events: EventsRepository,
		@Inject(DrizzleService) private readonly drizzle: DrizzleService,
		@Inject(AuditService) private readonly audit: AuditService,
	) {}

	async forEvent(eventId: number): Promise<EventDirectPayments> {
		await this.assertEvent(eventId)
		const rows = await this.repository.entries(eventId)
		const cents = rows
			.filter((r) => !r.entry.voidedAt)
			.reduce((sum, r) => sum + Math.round(Number(r.entry.amount) * 100), 0)
		return {
			eventId,
			total: cents / 100,
			entries: rows.map(({ entry, ...r }) => ({
				id: entry.id,
				eventId,
				method: entry.method as DirectPaymentMethod,
				amount: Number(entry.amount),
				paidBy: entry.paidBy,
				note: entry.note,
				recordedBy: fullName(r.recorderFirst, r.recorderLast),
				recordedAt: fromMysqlDatetime(entry.recordedAt),
				voided: entry.voidedAt
					? {
							by: fullName(r.voiderFirst, r.voiderLast),
							at: fromMysqlDatetime(entry.voidedAt),
							reason: entry.voidReason ?? "",
						}
					: null,
			})),
		}
	}

	async record(
		eventId: number,
		body: unknown,
		context: AuditContext,
	): Promise<EventDirectPayments> {
		const values = parseBody(createSchema, body)
		await this.assertEvent(eventId)
		await this.drizzle.db.transaction(async (tx) => {
			const id = await this.repository.insert(tx, {
				...values,
				eventId,
				amount: values.amount.toFixed(2),
				recordedById: context.actorId,
				recordedAt: toDbString(new Date()),
			})
			await this.audit.record(tx, context, {
				operation: "direct-payment.record",
				entityType: "direct_payment",
				entityId: id,
				eventId,
				before: {},
				after: values,
			})
		})
		return this.forEvent(eventId)
	}

	async void(
		eventId: number,
		entryId: number,
		body: unknown,
		context: AuditContext,
	): Promise<EventDirectPayments> {
		const { reason } = parseBody(voidSchema, body)
		await this.drizzle.db.transaction(async (tx) => {
			const entry = await this.repository.lock(tx, entryId)
			if (!entry || entry.eventId !== eventId) {
				throw new NotFoundException(`Direct payment ${entryId} not found in event ${eventId}`)
			}
			if (entry.voidedAt) throw new ConflictException("That entry is already voided")
			await this.repository.update(tx, entryId, {
				voidedById: context.actorId,
				voidedAt: toDbString(new Date()),
				voidReason: reason,
			})
			await this.audit.record(tx, context, {
				operation: "direct-payment.void",
				entityType: "direct_payment",
				entityId: entryId,
				eventId,
				before: { voided: false },
				after: { voided: true, amount: Number(entry.amount), reason },
			})
		})
		return this.forEvent(eventId)
	}

	private async assertEvent(eventId: number): Promise<void> {
		if (!(await this.events.existsById(eventId))) {
			throw new NotFoundException(`Event ${eventId} not found`)
		}
	}
}
