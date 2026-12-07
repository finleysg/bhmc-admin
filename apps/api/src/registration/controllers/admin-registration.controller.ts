import { Body, Controller, Get, Inject, Param, ParseIntPipe, Patch, Query } from "@nestjs/common"
import type { Player, PlayerQuery, PlayerUpdate } from "@repo/domain/types"

import { Audit, type AuditContext } from "../../audit"
import { ClubAdmin, EventAdmin, Roles } from "../../auth"
import { PlayerService } from "../services/player.service"

/**
 * Player lookups for admin pickers and a player's details. Event
 * player management (adding, dropping, moving, replacing, swapping) is under /events/:eventId.
 */
@Controller("registration")
@EventAdmin()
export class AdminRegistrationController {
	constructor(@Inject(PlayerService) private readonly players: PlayerService) {}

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
}
