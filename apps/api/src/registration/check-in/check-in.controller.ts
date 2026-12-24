import {
	Body,
	Controller,
	Delete,
	Get,
	HttpCode,
	Inject,
	Param,
	ParseIntPipe,
	Post,
	Query,
} from "@nestjs/common"
import type { CheckInEvent, EventCheckIn } from "@repo/domain/types"

import { Audit, type AuditContext } from "../../audit"
import { Roles } from "../../auth"

import { CheckInService } from "./check-in.service"

/** Check-in at the first tee: all that the Starter role can use. */
@Controller("check-in")
@Roles("starter", "event-admin")
export class CheckInController {
	constructor(@Inject(CheckInService) private readonly service: CheckInService) {}

	/** The events around today. */
	@Get()
	async upcoming(): Promise<CheckInEvent[]> {
		return this.service.upcoming()
	}

	/** The event's groups in tee order, with each player's fees. */
	@Get(":eventId")
	async forEvent(
		@Param("eventId", ParseIntPipe) eventId: number,
		@Query("round", new ParseIntPipe({ optional: true })) round?: number,
	): Promise<EventCheckIn> {
		return this.service.forEvent(eventId, round)
	}

	/** Records cash from a player: `{ eventFeeIds, amount }`. */
	@Post(":eventId/slots/:slotId/cash")
	@HttpCode(204)
	async recordCash(
		@Param("eventId", ParseIntPipe) eventId: number,
		@Param("slotId", ParseIntPipe) slotId: number,
		@Body() body: unknown,
		@Audit() audit: AuditContext,
	): Promise<void> {
		await this.service.recordCash(eventId, slotId, body, audit)
	}

	/** Undoes cash recorded here by mistake. */
	@Delete(":eventId/cash/:paymentId")
	@HttpCode(204)
	async undoCash(
		@Param("eventId", ParseIntPipe) eventId: number,
		@Param("paymentId", ParseIntPipe) paymentId: number,
		@Audit() audit: AuditContext,
	): Promise<void> {
		await this.service.undoCash(eventId, paymentId, audit)
	}
}
