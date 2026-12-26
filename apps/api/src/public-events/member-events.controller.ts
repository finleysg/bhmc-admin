import { Controller, Get, Inject, Param, ParseIntPipe, Query, Req } from "@nestjs/common"

import type { AuthenticatedRequest } from "../auth"

import { PublicEventsService } from "./public-events.service"

/** A signed-in member's own events, for the public site. */
@Controller("member/events")
export class MemberEventsController {
	constructor(@Inject(PublicEventsService) private readonly events: PublicEventsService) {}

	/** The ids of the events the caller is signed up for, in one season or all of them. */
	@Get()
	eventIds(
		@Req() req: AuthenticatedRequest,
		@Query("season", new ParseIntPipe({ optional: true })) season?: number,
	): Promise<number[]> {
		return this.events.eventIdsOf(req.user.playerId, season)
	}

	/** The caller's tee time in each round, with the code that opens scoring in Golf Genius. */
	@Get(":eventId/pairings")
	pairings(@Param("eventId", ParseIntPipe) eventId: number, @Req() req: AuthenticatedRequest) {
		return this.events.pairings(eventId, req.user.playerId)
	}
}
