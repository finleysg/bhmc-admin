import {
	Body,
	Controller,
	Get,
	Inject,
	Param,
	ParseIntPipe,
	Post,
	Query,
	Req,
} from "@nestjs/common"
import type { EventPayouts, EventPayoutTotals } from "@repo/domain/types"

import { Audit, type AuditContext } from "../audit"
import { type AuthenticatedRequest, Roles, Superuser } from "../auth"

import { PayoutsService } from "./payouts.service"

/** Event payouts: the only part of an event the Payouts role can use. */
@Controller()
@Roles("payouts", "event-admin")
export class PayoutsController {
	constructor(@Inject(PayoutsService) private readonly service: PayoutsService) {}

	/** The season's events with payouts, and where each stands. */
	@Get("payouts")
	async forSeason(@Query("season", ParseIntPipe) season: number): Promise<EventPayoutTotals[]> {
		return this.service.forSeason(season)
	}

	@Get("events/:eventId/payouts")
	async forEvent(@Param("eventId", ParseIntPipe) eventId: number): Promise<EventPayouts> {
		return this.service.forEvent(eventId)
	}

	/**
	 * Marks Confirmed credit payouts Posted, or cash payouts Delivered: `{ method }`. A superuser can
	 * add `notify: false` to skip the players' emails.
	 */
	@Post("events/:eventId/payouts/settle")
	async settle(
		@Param("eventId", ParseIntPipe) eventId: number,
		@Body() body: unknown,
		@Audit() audit: AuditContext,
		@Req() req: AuthenticatedRequest,
	): Promise<EventPayouts> {
		return this.service.settle(eventId, body, audit, req.user.isSuperuser)
	}

	/** Puts off everyone's reminders: `{ method, days }`. */
	@Post("events/:eventId/payouts/snooze")
	async snooze(
		@Param("eventId", ParseIntPipe) eventId: number,
		@Body() body: unknown,
		@Audit() audit: AuditContext,
	): Promise<EventPayouts> {
		return this.service.snooze(eventId, body, audit)
	}

	/** Undoes settling, for a mistake: `{ method, reason }`. */
	@Post("events/:eventId/payouts/reverse")
	@Superuser()
	async reverse(
		@Param("eventId", ParseIntPipe) eventId: number,
		@Body() body: unknown,
		@Audit() audit: AuditContext,
	): Promise<EventPayouts> {
		return this.service.reverse(eventId, body, audit)
	}
}
