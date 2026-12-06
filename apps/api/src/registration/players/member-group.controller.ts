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
	UseInterceptors,
} from "@nestjs/common"
import type {
	AvailableSlotGroup,
	DropPlayersResult,
	EventGroup,
	MovePlayersResult,
	ReplacePlayerResult,
} from "@repo/domain/types"
import { RegistrationStatusChoices } from "@repo/domain/types"

import type { AuthenticatedRequest } from "../../auth"
import { parseBody } from "../../common"
import { EventsService } from "../../events"
import { RevalidatePublicEventsInterceptor } from "../../public-site"

import { EventPlayerService, type EventPlayerActor } from "./event-player.service"
import { memberDropSchema, memberMoveSchema, replaceSchema } from "./event-players.schemas"

/**
 * A member managing their own group from the public site (any signed-in user). The group is the
 * one the caller is in, so a member can't reach another group. Members may drop players, move
 * the whole group, and replace a player; dropping before signups end refunds the dropped
 * players' Stripe fees.
 */
@Controller("events/:eventId/my-group")
export class MemberGroupController {
	constructor(
		@Inject(EventPlayerService) private readonly service: EventPlayerService,
		@Inject(EventsService) private readonly events: EventsService,
	) {}

	@Get()
	async group(
		@Param("eventId", ParseIntPipe) eventId: number,
		@Req() req: AuthenticatedRequest,
	): Promise<EventGroup> {
		return this.service.group(eventId, await this.service.groupIdOf(eventId, req.user.playerId))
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

	@Post("drop")
	@UseInterceptors(RevalidatePublicEventsInterceptor)
	async drop(
		@Param("eventId", ParseIntPipe) eventId: number,
		@Body() body: unknown,
		@Req() req: AuthenticatedRequest,
	): Promise<DropPlayersResult> {
		const { slotIds } = parseBody(memberDropSchema, body)
		const groupId = await this.service.groupIdOf(eventId, req.user.playerId)
		const event = await this.events.getEventById(eventId)
		const beforeSignupEnd = !event.signupEnd || new Date() < new Date(event.signupEnd)
		const refundFeeIds = beforeSignupEnd
			? (await this.service.group(eventId, groupId)).slots
					.filter((s) => slotIds.includes(s.id))
					.flatMap((s) => s.fees.filter((f) => f.refundable).map((f) => f.id))
			: []
		return this.service.drop(eventId, groupId, { slotIds, refundFeeIds }, member(req))
	}

	/** Moves the whole group. */
	@Post("move")
	@UseInterceptors(RevalidatePublicEventsInterceptor)
	async move(
		@Param("eventId", ParseIntPipe) eventId: number,
		@Body() body: unknown,
		@Req() req: AuthenticatedRequest,
	): Promise<MovePlayersResult> {
		const destination = parseBody(memberMoveSchema, body)
		const groupId = await this.service.groupIdOf(eventId, req.user.playerId)
		const slotIds = (await this.service.group(eventId, groupId)).slots
			.filter((s) => s.status === RegistrationStatusChoices.RESERVED && s.playerId !== null)
			.map((s) => s.id)
		return this.service.move(eventId, groupId, { slotIds, ...destination }, member(req))
	}

	@Post("replace")
	@UseInterceptors(RevalidatePublicEventsInterceptor)
	async replace(
		@Param("eventId", ParseIntPipe) eventId: number,
		@Body() body: unknown,
		@Req() req: AuthenticatedRequest,
	): Promise<ReplacePlayerResult> {
		const input = parseBody(replaceSchema, body)
		const groupId = await this.service.groupIdOf(eventId, req.user.playerId)
		return this.service.replace(eventId, groupId, input, member(req))
	}
}

function member(req: AuthenticatedRequest): EventPlayerActor {
	return { kind: "member", userId: req.user.id, playerId: req.user.playerId }
}
