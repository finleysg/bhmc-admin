import {
	Body,
	Controller,
	Get,
	HttpCode,
	Inject,
	Param,
	ParseIntPipe,
	Post,
	Put,
	Query,
	Req,
	UseInterceptors,
} from "@nestjs/common"
import type {
	AddPlayersResult,
	AvailableSlotGroup,
	DropPlayersPlan,
	DropPlayersResult,
	EventGroup,
	EventPlayerRow,
	MovePlayersPlan,
	MovePlayersResult,
	Page,
	ReplacePlayerPlan,
	ReplacePlayerResult,
	SwapPlayersPlan,
	SwapPlayersResult,
} from "@repo/domain/types"

import { Audit, type AuditContext } from "../../audit"
import { EventAdmin, type AuthenticatedRequest } from "../../auth"
import { parseBody, parsePaging, searchTerm } from "../../common"
import { RevalidatePublicEventsInterceptor } from "../../public-site"

import { EventPlayerService } from "./event-player.service"
import {
	addSchema,
	dropSchema,
	moveSchema,
	notesSchema,
	replaceSchema,
	swapSchema,
} from "./event-players.schemas"

/** Event player management for admins: an event's players and groups, and changes to them. */
@Controller("events/:eventId")
@EventAdmin()
export class EventPlayersController {
	constructor(@Inject(EventPlayerService) private readonly service: EventPlayerService) {}

	/** The event's players (paged, ADR 0008), matching a name, email, or GHIN. */
	@Get("players")
	list(
		@Param("eventId", ParseIntPipe) eventId: number,
		@Query() query: { q?: string; page?: string; pageSize?: string },
	): Promise<Page<EventPlayerRow>> {
		return this.service.list(eventId, searchTerm(query.q), parsePaging(query))
	}

	/** Adds players as a new group, signed up by the admin. */
	@Post("players")
	@UseInterceptors(RevalidatePublicEventsInterceptor)
	add(
		@Param("eventId", ParseIntPipe) eventId: number,
		@Body() body: unknown,
		@Audit() audit: AuditContext,
		@Req() req: AuthenticatedRequest,
	): Promise<AddPlayersResult> {
		const signedUpBy = `${req.user.firstName} ${req.user.lastName}`.trim() || "Admin"
		return this.service.add(eventId, parseBody(addSchema, body), { audit, signedUpBy })
	}

	@Get("groups/:registrationId")
	group(
		@Param("eventId", ParseIntPipe) eventId: number,
		@Param("registrationId", ParseIntPipe) registrationId: number,
	): Promise<EventGroup> {
		return this.service.group(eventId, registrationId)
	}

	/** Starts on a course with room for `players`. */
	@Get("open-spots")
	openSpots(
		@Param("eventId", ParseIntPipe) eventId: number,
		@Query("courseId", ParseIntPipe) courseId: number,
		@Query("players", ParseIntPipe) players: number,
	): Promise<AvailableSlotGroup[]> {
		return this.service.openSpots(eventId, courseId, players)
	}

	// Previews (dry runs, for the CLI): what each change would do, changing nothing.

	@Post("groups/:registrationId/drop/preview")
	@HttpCode(200)
	previewDrop(
		@Param("eventId", ParseIntPipe) eventId: number,
		@Param("registrationId", ParseIntPipe) registrationId: number,
		@Body() body: unknown,
	): Promise<DropPlayersPlan> {
		return this.service.planDrop(eventId, registrationId, parseBody(dropSchema, body))
	}

	@Post("groups/:registrationId/move/preview")
	@HttpCode(200)
	previewMove(
		@Param("eventId", ParseIntPipe) eventId: number,
		@Param("registrationId", ParseIntPipe) registrationId: number,
		@Body() body: unknown,
	): Promise<MovePlayersPlan> {
		return this.service.planMove(eventId, registrationId, parseBody(moveSchema, body))
	}

	@Post("groups/:registrationId/replace/preview")
	@HttpCode(200)
	previewReplace(
		@Param("eventId", ParseIntPipe) eventId: number,
		@Param("registrationId", ParseIntPipe) registrationId: number,
		@Body() body: unknown,
	): Promise<ReplacePlayerPlan> {
		return this.service.planReplace(eventId, registrationId, parseBody(replaceSchema, body))
	}

	@Post("swap/preview")
	@HttpCode(200)
	previewSwap(
		@Param("eventId", ParseIntPipe) eventId: number,
		@Body() body: unknown,
	): Promise<SwapPlayersPlan> {
		return this.service.planSwap(eventId, parseBody(swapSchema, body))
	}

	@Post("groups/:registrationId/drop")
	@UseInterceptors(RevalidatePublicEventsInterceptor)
	drop(
		@Param("eventId", ParseIntPipe) eventId: number,
		@Param("registrationId", ParseIntPipe) registrationId: number,
		@Body() body: unknown,
		@Audit() audit: AuditContext,
	): Promise<DropPlayersResult> {
		return this.service.drop(eventId, registrationId, parseBody(dropSchema, body), {
			kind: "admin",
			audit,
		})
	}

	@Post("groups/:registrationId/move")
	@UseInterceptors(RevalidatePublicEventsInterceptor)
	move(
		@Param("eventId", ParseIntPipe) eventId: number,
		@Param("registrationId", ParseIntPipe) registrationId: number,
		@Body() body: unknown,
		@Audit() audit: AuditContext,
	): Promise<MovePlayersResult> {
		return this.service.move(eventId, registrationId, parseBody(moveSchema, body), {
			kind: "admin",
			audit,
		})
	}

	@Post("groups/:registrationId/replace")
	@UseInterceptors(RevalidatePublicEventsInterceptor)
	replace(
		@Param("eventId", ParseIntPipe) eventId: number,
		@Param("registrationId", ParseIntPipe) registrationId: number,
		@Body() body: unknown,
		@Audit() audit: AuditContext,
	): Promise<ReplacePlayerResult> {
		return this.service.replace(eventId, registrationId, parseBody(replaceSchema, body), {
			kind: "admin",
			audit,
		})
	}

	@Put("groups/:registrationId/notes")
	async notes(
		@Param("eventId", ParseIntPipe) eventId: number,
		@Param("registrationId", ParseIntPipe) registrationId: number,
		@Body() body: unknown,
		@Audit() audit: AuditContext,
	): Promise<{ registrationId: number; notes: string | null }> {
		const { notes } = parseBody(notesSchema, body)
		await this.service.updateNotes(eventId, registrationId, notes, audit)
		return { registrationId, notes }
	}

	@Post("swap")
	@UseInterceptors(RevalidatePublicEventsInterceptor)
	swap(
		@Param("eventId", ParseIntPipe) eventId: number,
		@Body() body: unknown,
		@Audit() audit: AuditContext,
	): Promise<SwapPlayersResult> {
		return this.service.swap(eventId, parseBody(swapSchema, body), audit)
	}
}
