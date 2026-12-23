import {
	ClassSerializerInterceptor,
	Controller,
	Get,
	Inject,
	Logger,
	Param,
	ParseIntPipe,
	Query,
	UseInterceptors,
} from "@nestjs/common"
import { ClubEvent } from "@repo/domain/types"

import { EventAdmin, Roles } from "../auth"

import { EventsRepository } from "./events.repository"
import { toEvent } from "./mappers"
import { EventsService } from "./events.service"

@Controller("events")
@EventAdmin()
export class EventsController {
	private readonly logger = new Logger(EventsController.name)

	constructor(
		@Inject(EventsRepository) private readonly events: EventsRepository,
		@Inject(EventsService) private readonly service: EventsService,
	) {}

	@Get()
	@Roles("event-admin", "club-admin") // announcement event picker
	async getEventsBySeason(@Query("season", ParseIntPipe) season: number): Promise<ClubEvent[]> {
		return this.service.getEventsBySeason(season)
	}

	@Get("search")
	async searchEventsByDate(@Query("date") date: string): Promise<ClubEvent[]> {
		this.logger.log("Received date: " + date)
		if (!date) {
			throw new Error("Date query parameter is required")
		}
		const results = await this.events.findEventsByDate(date)
		return results.map((r) => toEvent(r))
	}

	@Get("season-registration/:season")
	@Roles("event-admin", "club-admin") // membership page
	async getSeasonRegistrationEventId(
		@Param("season", ParseIntPipe) season: number,
	): Promise<{ eventId: number }> {
		const eventId = await this.service.getSeasonRegistrationEventId(season)
		return { eventId }
	}

	@UseInterceptors(ClassSerializerInterceptor)
	@Get(":eventId")
	async getEventById(@Param("eventId", ParseIntPipe) eventId: number): Promise<ClubEvent> {
		return await this.service.getCompleteClubEventById(eventId, false)
	}
}
