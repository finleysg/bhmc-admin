import { Body, Controller, Get, Inject, Param, ParseIntPipe, Post } from "@nestjs/common"
import type { EventDirectPayments } from "@repo/domain/types"

import { Audit, type AuditContext } from "../audit"
import { EventAdmin } from "../auth"

import { DirectPaymentsService } from "./direct-payments.service"

/** Money paid directly for an event, outside registration (Event Admin; starters use check-in). */
@Controller("events/:eventId/direct-payments")
@EventAdmin()
export class DirectPaymentsController {
	constructor(@Inject(DirectPaymentsService) private readonly service: DirectPaymentsService) {}

	@Get()
	async forEvent(@Param("eventId", ParseIntPipe) eventId: number): Promise<EventDirectPayments> {
		return this.service.forEvent(eventId)
	}

	/** Records a payment: `{ method, amount, paidBy, note }`. */
	@Post()
	async record(
		@Param("eventId", ParseIntPipe) eventId: number,
		@Body() body: unknown,
		@Audit() audit: AuditContext,
	): Promise<EventDirectPayments> {
		return this.service.record(eventId, body, audit)
	}

	/** Voids an entry recorded by mistake: `{ reason }`. */
	@Post(":entryId/void")
	async void(
		@Param("eventId", ParseIntPipe) eventId: number,
		@Param("entryId", ParseIntPipe) entryId: number,
		@Body() body: unknown,
		@Audit() audit: AuditContext,
	): Promise<EventDirectPayments> {
		return this.service.void(eventId, entryId, body, audit)
	}
}
