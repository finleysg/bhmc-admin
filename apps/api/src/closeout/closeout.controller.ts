import {
	BadRequestException,
	Controller,
	Get,
	Inject,
	Param,
	ParseIntPipe,
	Post,
	Query,
	Res,
} from "@nestjs/common"
import type { Response } from "express"
import type {
	ChampionView,
	EventCloseout,
	LowScoreView,
	PublishedDocument,
} from "@repo/domain/types"

import { Audit, type AuditContext } from "../audit"
import { EventAdmin } from "../auth"
import { Actor } from "../library/library.controller"
import type { LibraryActor } from "../library/library.service"

import { CloseoutService } from "./closeout.service"
import { ResultsPdfService } from "./results-pdf.service"

/** Results and closeout (Event Admin). */
@Controller()
@EventAdmin()
export class CloseoutController {
	constructor(
		@Inject(CloseoutService) private readonly service: CloseoutService,
		@Inject(ResultsPdfService) private readonly resultsPdf: ResultsPdfService,
	) {}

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

	/** The results PDF, to preview before posting (`download=true` to save it instead). */
	@Get("events/:eventId/results-pdf")
	async resultsPdfFile(
		@Param("eventId", ParseIntPipe) eventId: number,
		@Query("download") download: string | undefined,
		@Res() res: Response,
	) {
		const pdf = await this.resultsPdf.render(eventId)
		res.setHeader("Content-Type", "application/pdf")
		res.setHeader(
			"Content-Disposition",
			`${download === "true" ? "attachment" : "inline"}; filename="${pdf.filename}"`,
		)
		res.send(pdf.data)
	}

	/** Makes the results PDF and posts it on the event page (filed in the library, published). */
	@Post("events/:eventId/results-pdf")
	async postResultsPdf(
		@Actor() actor: LibraryActor,
		@Param("eventId", ParseIntPipe) eventId: number,
	): Promise<PublishedDocument> {
		return this.resultsPdf.post(actor, eventId)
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
