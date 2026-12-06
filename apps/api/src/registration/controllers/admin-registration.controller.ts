import { Body, Controller, Get, Inject, Param, ParseIntPipe, Patch, Query } from "@nestjs/common"
import type { Player, PlayerQuery, PlayerUpdate } from "@repo/domain/types"

import { Audit, type AuditContext } from "../../audit"
import { ClubAdmin, EventAdmin, Roles } from "../../auth"
import { PlayerService } from "../services/player.service"
import { RegistrationService } from "../services/registration.service"

/**
 * Player lookups for admin pickers, a player's details, and an event's open spot count. Event
 * player management (adding, dropping, moving, replacing, swapping) is under /events/:eventId.
 */
@Controller("registration")
@EventAdmin()
export class AdminRegistrationController {
	constructor(
		@Inject(PlayerService) private readonly players: PlayerService,
		@Inject(RegistrationService) private readonly registrationService: RegistrationService,
	) {}

	/** Players matching a name, GHIN, or email, for pickers. */
	@Get("players")
	@Roles("event-admin", "club-admin")
	async playerQuery(@Query() query: PlayerQuery) {
		return this.players.searchPlayers({
			searchText: query.searchText,
			isMember: query.isMember === undefined ? undefined : String(query.isMember) === "true",
			eventId: query.eventId ? Number(query.eventId) : undefined,
			excludeRegistered:
				query.excludeRegistered === undefined
					? undefined
					: String(query.excludeRegistered) === "true",
		})
	}

	@Get("players/:playerId")
	@Roles("event-admin", "club-admin")
	async getPlayer(@Param("playerId", ParseIntPipe) playerId: number): Promise<Player> {
		return this.players.findPlayerById(playerId)
	}

	@Patch("players/:playerId")
	@ClubAdmin()
	async updatePlayer(
		@Param("playerId", ParseIntPipe) playerId: number,
		@Body() body: PlayerUpdate,
		@Audit() audit: AuditContext,
	): Promise<Player> {
		return this.players.updatePlayer(playerId, body, audit)
	}

	/** How many of the event's spots are open, of the total (the admin's event status). */
	@Get(":eventId/available-spots")
	async getAvailableSpots(
		@Param("eventId", ParseIntPipe) eventId: number,
	): Promise<{ availableSpots: number; totalSpots: number }> {
		return this.registrationService.getAvailableSpots(eventId)
	}
}
