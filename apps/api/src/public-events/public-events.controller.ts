import { Controller, Get, Inject, ParseIntPipe, Query } from "@nestjs/common"

import { Public } from "../auth"

import { PublicEventsService } from "./public-events.service"

const OptionalInt = new ParseIntPipe({ optional: true })

/**
 * The events, tee sheets, and sign-up lists the public site shows, for anyone. Bodies are the ones
 * Django served under /api, except that a player is only an id and a name, and a registration
 * leaves out its notes.
 */
@Controller("public")
@Public()
export class PublicEventsController {
	constructor(@Inject(PublicEventsService) private readonly events: PublicEventsService) {}

	/** `season=0` is every season. */
	@Get("events")
	list(
		@Query("season", OptionalInt) season?: number,
		@Query("year", OptionalInt) year?: number,
		@Query("month", OptionalInt) month?: number,
	) {
		return this.events.list({ season, year, month })
	}

	@Get("registration-slots")
	slots(@Query("event_id", ParseIntPipe) eventId: number) {
		return this.events.slots(eventId)
	}

	@Get("registrations")
	registrations(@Query("event_id", ParseIntPipe) eventId: number) {
		return this.events.registrations(eventId)
	}
}
