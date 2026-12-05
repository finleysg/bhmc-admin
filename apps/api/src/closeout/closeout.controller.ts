import { Controller, Get, Inject, Param, ParseIntPipe, Post } from "@nestjs/common"
import type { EventCloseout } from "@repo/domain/types"

import { Audit, type AuditContext } from "../audit"
import { EventAdmin } from "../auth"

import { CloseoutService } from "./closeout.service"

/** Results and closeout (Event Admin). */
@Controller()
@EventAdmin()
export class CloseoutController {
	constructor(@Inject(CloseoutService) private readonly service: CloseoutService) {}

	/** The closeout checklist: the imports that apply to the event, then closing it. */
	@Get("events/:eventId/closeout")
	async forEvent(@Param("eventId", ParseIntPipe) eventId: number): Promise<EventCloseout> {
		return this.service.forEvent(eventId)
	}

	/** Close the event after the challenge period: its results are final and payouts confirmed. */
	@Post("events/:eventId/close")
	async close(
		@Param("eventId", ParseIntPipe) eventId: number,
		@Audit() audit: AuditContext,
	): Promise<EventCloseout> {
		return this.service.close(eventId, audit)
	}
}
