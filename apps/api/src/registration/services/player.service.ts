import { Inject, Injectable, Logger, NotFoundException } from "@nestjs/common"
import type { Page, Player, PlayerQuery, PlayerUpdate } from "@repo/domain/types"

import { AuditService, type AuditContext } from "../../audit"
import { toPage, type Paging } from "../../common"
import { AuthUserRepository } from "../../auth"
import { DrizzleService } from "../../database"
import { toPlayer } from "../mappers"
import { RegistrationRepository } from "../repositories/registration.repository"

/** Players: lookups, the club player list, and updates. */
@Injectable()
export class PlayerService {
	private readonly logger = new Logger(PlayerService.name)

	constructor(
		@Inject(DrizzleService) private drizzle: DrizzleService,
		@Inject(RegistrationRepository) private repository: RegistrationRepository,
		@Inject(AuthUserRepository) private readonly authUserRepository: AuthUserRepository,
		@Inject(AuditService) private readonly audit: AuditService,
	) {}

	/** Find a player by id */
	async findPlayerById(playerId: number): Promise<Player> {
		try {
			const player = await this.repository.findPlayerById(playerId)
			return toPlayer(player)
		} catch {
			throw new NotFoundException(`Player ${playerId} not found`)
		}
	}

	/** Find a player by id */
	async findPlayerByGhin(ghin: string): Promise<Player | undefined> {
		const player = await this.repository.findPlayerByGhin(ghin)
		return player ? toPlayer(player) : undefined
	}

	/** Return all members */
	async getMembers(): Promise<Player[]> {
		const members = await this.repository.findMemberPlayers()
		return members.map((player) => toPlayer(player))
	}

	/** One page of players for the club player list (ADR 0008). */
	async listPlayers(
		filter: { q?: string; isMember?: boolean },
		paging: Paging,
	): Promise<Page<Player>> {
		const { rows, total } = await this.repository.listPlayers(filter, paging)
		return toPage(rows.map(toPlayer), total, paging)
	}

	/** Search players by name/GHIN with membership filter. */
	async searchPlayers(query: PlayerQuery): Promise<Player[]> {
		let players: Player[] = []
		const { searchText, isMember, eventId, excludeRegistered } = query

		if (searchText) {
			const results = await this.repository.findPlayersByText(searchText)
			results.forEach((r) => players.push(toPlayer(r)))
			this.logger.debug("Players found: {players}", players.length)
		} else {
			const results = await this.repository.getPlayers()
			results.forEach((r) => players.push(toPlayer(r)))
		}

		if (isMember !== undefined) {
			players = players.filter((p) => p.isMember === isMember)
			this.logger.debug("Players found after isMember filter: {players}", players.length)
		}

		if (excludeRegistered && eventId) {
			const registered = await this.repository.findRegisteredPlayers(eventId)
			const registeredIds = new Set(registered.map((r) => r.id))
			const filtered = players.filter((p) => !registeredIds.has(p.id))
			this.logger.debug("Players found after excludeRegistered filter: {players}", filtered.length)
			return filtered
		}

		return players
	}

	/** Update player's Golf Genius ID. */
	async updatePlayerGgId(playerId: number, ggId: string): Promise<Player> {
		const row = await this.repository.updatePlayer(playerId, { ggId })
		return toPlayer(row)
	}

	/**
	 * Update editable player fields, keeping the login account's name and email in
	 * step. The change and its audit entry are written in one transaction.
	 */
	async updatePlayer(playerId: number, data: PlayerUpdate, context: AuditContext): Promise<Player> {
		const dbData: Record<string, unknown> = { ...data }
		if (data.isMember !== undefined) {
			dbData.isMember = data.isMember ? 1 : 0
		}

		const authData: Partial<{
			firstName: string
			lastName: string
			email: string
			username: string
		}> = {}
		if (data.firstName !== undefined) authData.firstName = data.firstName
		if (data.lastName !== undefined) authData.lastName = data.lastName
		if (data.email !== undefined) {
			authData.email = data.email
			authData.username = data.email
		}

		await this.drizzle.db.transaction(async (tx) => {
			// Read "before" under a row lock, so a concurrent update can't leave a stale diff.
			const playerRow = await this.repository.lockPlayer(tx, playerId)
			await this.repository.updatePlayer(playerId, dbData, tx)
			if (playerRow.userId && Object.keys(authData).length > 0) {
				await this.authUserRepository.update(playerRow.userId, authData, tx)
			}
			await this.audit.record(tx, context, {
				operation: "player.update",
				entityType: "player",
				entityId: playerId,
				before: { ...toPlayer(playerRow) },
				after: { ...data },
			})
		})

		const row = await this.repository.findPlayerById(playerId)
		return toPlayer(row)
	}
}
