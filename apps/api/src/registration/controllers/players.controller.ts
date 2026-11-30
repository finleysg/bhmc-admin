import { Controller, Get, Inject, Query } from "@nestjs/common"
import type { Page, Player } from "@repo/domain/types"

import { Roles } from "../../auth"
import { parsePaging, searchTerm } from "../../common"
import { PlayerService } from "../services/player.service"

/** "yes" for members, "no" for non-members; anything else means everyone. */
function memberParam(value: string | undefined): boolean | undefined {
	return value === "yes" ? true : value === "no" ? false : undefined
}

/**
 * The club player list (paged, ADR 0008). Pickers that need a short list of matches keep using
 * GET /registration/players.
 */
@Controller("players")
@Roles("event-admin", "club-admin")
export class PlayersController {
	constructor(@Inject(PlayerService) private readonly players: PlayerService) {}

	/** Players by name, matching a name, email, or GHIN; `member` is yes or no. */
	@Get()
	list(
		@Query() query: { q?: string; member?: string; page?: string; pageSize?: string },
	): Promise<Page<Player>> {
		return this.players.listPlayers(
			{ q: searchTerm(query.q), isMember: memberParam(query.member) },
			parsePaging(query),
		)
	}
}
