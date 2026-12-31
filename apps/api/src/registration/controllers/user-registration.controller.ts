import {
	Body,
	Controller,
	Get,
	Inject,
	Logger,
	NotFoundException,
	Param,
	ParseIntPipe,
	Patch,
	Post,
	Put,
	Query,
	Req,
} from "@nestjs/common"

import { RegistrationWithSlots } from "@repo/domain/types"

import type {
	AddPlayersRequest,
	CancelRegistrationRequest,
	Player,
	ReleasePlayersRequest,
	ReserveRequest,
	UpdateNotesRequest,
	UpdateSlotPlayerRequest,
} from "@repo/domain/types"
import { ChangeLogService } from "../services/changelog.service"
import { RegistrationService } from "../services/registration.service"
import { PlayerService } from "../services/player.service"
import type { AuthenticatedRequest } from "../../auth"

@Controller("registration")
export class UserRegistrationController {
	private readonly logger = new Logger(UserRegistrationController.name)

	constructor(
		@Inject(ChangeLogService) private readonly changeLog: ChangeLogService,
		@Inject(RegistrationService) private readonly flowService: RegistrationService,
		@Inject(PlayerService) private readonly playerService: PlayerService,
	) {}

	/**
	 * Create a registration and reserve slots.
	 * POST /registration
	 */
	@Post()
	async createRegistration(
		@Req() req: AuthenticatedRequest,
		@Body() dto: ReserveRequest,
	): Promise<RegistrationWithSlots> {
		const user = req.user

		this.logger.log(`Creating registration for user ${user.id} event ${dto.eventId}`)

		return this.flowService.createAndReserve(user, dto)
	}

	/**
	 * Search players by name, email, or GHIN.
	 * GET /registration/player-search?pattern=xyz&is_member=true&event_id=1&exclude_registered=true
	 */
	@Get("player-search")
	async searchPlayers(
		@Query("pattern") pattern?: string,
		@Query("is_member") isMember?: string,
		@Query("event_id") eventId?: string,
		@Query("exclude_registered") excludeRegistered?: string,
	): Promise<Player[]> {
		if (!pattern || pattern.length < 3) {
			return []
		}
		return this.playerService.searchPlayers({
			searchText: pattern,
			isMember: isMember === undefined ? undefined : isMember === "true",
			eventId: eventId ? Number(eventId) : undefined,
			excludeRegistered: excludeRegistered === undefined ? undefined : excludeRegistered === "true",
		})
	}

	/**
	 * The caller's own registration for an event, or null.
	 * GET /registration?event_id=1
	 */
	@Get()
	async getOwnRegistration(
		@Req() req: AuthenticatedRequest,
		@Query("event_id", ParseIntPipe) eventId: number,
	): Promise<{ registration: RegistrationWithSlots | null }> {
		return {
			registration: await this.flowService.findPlayerRegistration(eventId, req.user.playerId),
		}
	}

	/**
	 * Get a registration by ID.
	 * GET /registration/:id
	 */
	@Get(":id")
	async getRegistration(
		@Req() req: AuthenticatedRequest,
		@Param("id", ParseIntPipe) registrationId: number,
	): Promise<RegistrationWithSlots> {
		const registration = await this.flowService.findRegistrationById(
			registrationId,
			req.user.playerId,
		)
		if (!registration) {
			throw new NotFoundException(`Registration ${registrationId} not found`)
		}

		return registration
	}

	/**
	 * Cancel a registration and release slots.
	 * PUT /registration/:id/cancel
	 */
	@Put(":id/cancel")
	async cancelRegistration(
		@Req() req: AuthenticatedRequest,
		@Param("id", ParseIntPipe) registrationId: number,
		@Body() dto: CancelRegistrationRequest,
	): Promise<{ success: boolean }> {
		this.logger.log(`Canceling registration ${registrationId}: ${dto.reason}`)
		await this.flowService.cancelRegistration(registrationId, req.user.playerId)

		return { success: true }
	}

	/**
	 * Update registration notes.
	 * PATCH /registration/:id
	 */
	@Patch(":id")
	async updateNotes(
		@Req() req: AuthenticatedRequest,
		@Param("id", ParseIntPipe) registrationId: number,
		@Body() dto: UpdateNotesRequest,
	): Promise<{ success: boolean }> {
		await this.flowService.updateNotes(registrationId, req.user.playerId, dto.notes)

		const reg = await this.flowService.findRegistrationById(registrationId, req.user.playerId)
		void this.changeLog.log({
			eventId: reg.eventId,
			registrationId,
			action: "add_notes",
			actorId: req.user.id,
			isAdmin: false,
			details: { notes: dto.notes },
		})

		return { success: true }
	}

	/**
	 * Update a slot's player assignment.
	 * PATCH /registration/slots/:id
	 */
	@Patch("slots/:id")
	async updateSlot(
		@Req() req: AuthenticatedRequest,
		@Param("id", ParseIntPipe) slotId: number,
		@Body() dto: UpdateSlotPlayerRequest,
	): Promise<{ success: boolean }> {
		const slot = await this.flowService.findSlotById(slotId)
		if (!slot.registrationId) {
			throw new NotFoundException(`Slot ${slotId} not associated with a registration`)
		}

		const reg = await this.flowService.findRegistrationById(slot.registrationId, req.user.playerId)
		if (!reg) {
			throw new NotFoundException(`Registration not found`)
		}

		this.logger.debug(`Updating slot ${slotId} player to ${dto.playerId}`)
		await this.flowService.updateSlotPlayer(slotId, dto.playerId)

		return { success: true }
	}

	/**
	 * Add players to a registration group.
	 * PUT /registration/:id/add_players
	 */
	@Put(":id/add-players")
	async addPlayers(
		@Req() req: AuthenticatedRequest,
		@Param("id", ParseIntPipe) registrationId: number,
		@Body() dto: AddPlayersRequest,
	): Promise<RegistrationWithSlots> {
		const playerIds = dto.players.map((p) => p.id)
		this.logger.log(`Adding ${playerIds.length} players to registration ${registrationId}`)

		const result = await this.flowService.addPlayersToRegistration(
			registrationId,
			playerIds,
			req.user.playerId,
		)

		const [playerNames, startInfo] = await Promise.all([
			this.changeLog.resolvePlayerNames(playerIds),
			this.changeLog.resolveStartInfo(registrationId, result.eventId),
		])
		void this.changeLog.log({
			eventId: result.eventId,
			registrationId,
			action: "add_players",
			actorId: req.user.id,
			isAdmin: false,
			details: { players: playerNames, ...startInfo },
		})

		return result
	}

	/**
	 * Release players added to a registration group who aren't paid for yet.
	 * PUT /registration/:id/release-players
	 */
	@Put(":id/release-players")
	async releasePlayers(
		@Req() req: AuthenticatedRequest,
		@Param("id", ParseIntPipe) registrationId: number,
		@Body() dto: ReleasePlayersRequest,
	): Promise<{ success: boolean }> {
		const released = await this.flowService.releaseAddedPlayers(
			registrationId,
			dto.players.map((p) => p.id),
			req.user.playerId,
		)
		if (released.length > 0) {
			const reg = await this.flowService.findRegistrationById(registrationId)
			void this.changeLog.log({
				eventId: reg.eventId,
				registrationId,
				action: "cancel",
				actorId: req.user.id,
				isAdmin: false,
				details: { players: await this.changeLog.resolvePlayerNames(released) },
			})
		}

		return { success: true }
	}
}
