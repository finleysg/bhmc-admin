import {
	BadRequestException,
	Controller,
	Get,
	Inject,
	Param,
	ParseIntPipe,
	Post,
	Query,
} from "@nestjs/common"
import type { ChampionView, EventCloseout, LowScoreView } from "@repo/domain/types"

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

	/** The season's low scores on each course, gross and net. */
	@Get("seasons/:season/low-scores")
	async lowScores(@Param("season", ParseIntPipe) season: number): Promise<LowScoreView[]> {
		return this.service.lowScores(season)
	}

	/** Champions for a season (`season`), an event (`eventId`), or both. */
	@Get("champions")
	async champions(
		@Query("season") season?: string,
		@Query("eventId") eventId?: string,
	): Promise<ChampionView[]> {
		return this.service.champions({ season: optionalInt(season), eventId: optionalInt(eventId) })
	}
}

function optionalInt(value: string | undefined): number | undefined {
	if (value === undefined || value === "") return undefined
	const n = Number(value)
	if (!Number.isInteger(n)) throw new BadRequestException(`"${value}" is not a whole number`)
	return n
}
