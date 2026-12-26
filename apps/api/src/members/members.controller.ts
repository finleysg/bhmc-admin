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
	Put,
	Query,
	Req,
} from "@nestjs/common"

import { Audit, type AuditContext } from "../audit"
import type { AuthenticatedRequest } from "../auth"

import { MembersService } from "./members.service"

const OptionalInt = new ParseIntPipe({ optional: true })

/**
 * The public site's pages for signed-in members: their own profile, friends, scores, results, and
 * points, and other members' profiles. "Own" is always the token's player.
 */
@Controller("member")
export class MembersController {
	constructor(@Inject(MembersService) private readonly members: MembersService) {}

	@Get("player")
	player(@Req() req: AuthenticatedRequest) {
		return this.members.player(req.user.playerId)
	}

	/** Saves the caller's name, email, GHIN, birth date, and phone number. */
	@Put("player")
	async updatePlayer(
		@Req() req: AuthenticatedRequest,
		@Body() body: unknown,
		@Audit() audit: AuditContext,
	) {
		await this.members.updatePlayer(req.user, body, audit)
		return this.members.player(req.user.playerId)
	}

	/** Another member's profile, as the directory shows it. */
	@Get("players/:playerId")
	profile(@Param("playerId", ParseIntPipe) playerId: number) {
		return this.members.profile(playerId)
	}

	@Get("friends")
	friends(@Req() req: AuthenticatedRequest) {
		return this.members.friends(req.user.playerId)
	}

	@Post("friends/:playerId")
	@HttpCode(204)
	addFriend(
		@Req() req: AuthenticatedRequest,
		@Param("playerId", ParseIntPipe) playerId: number,
	): Promise<void> {
		return this.members.addFriend(req.user.playerId, playerId)
	}

	@Delete("friends/:playerId")
	@HttpCode(204)
	removeFriend(
		@Req() req: AuthenticatedRequest,
		@Param("playerId", ParseIntPipe) playerId: number,
	): Promise<void> {
		return this.members.removeFriend(req.user.playerId, playerId)
	}

	/** Scorecards, by event date, for one season or all of them. */
	@Get("scores")
	scores(@Req() req: AuthenticatedRequest, @Query("season", OptionalInt) season?: number) {
		return this.members.scores(req.user.playerId, season)
	}

	@Get("results")
	results(@Req() req: AuthenticatedRequest, @Query("season", OptionalInt) season?: number) {
		return this.members.results(req.user.playerId, season)
	}

	@Get("points")
	points(@Req() req: AuthenticatedRequest, @Query("season", OptionalInt) season?: number) {
		return this.members.points(req.user.playerId, season)
	}
}
