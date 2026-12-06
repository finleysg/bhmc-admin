import { Inject, Injectable } from "@nestjs/common"
import { dummyCourse, dummyHole } from "@repo/domain/functions"
import type {
	CompleteRegistrationFee,
	PlayerMap,
	PlayerRecord,
	RegisteredPlayer,
} from "@repo/domain/types"

import { toCourse, toHole } from "../../courses/mappers"
import { DrizzleService } from "../../database"
import {
	toPlayer,
	toRegistration,
	toRegistrationFeeWithEventFee,
	toRegistrationSlot,
} from "../mappers"
import { RegistrationRepository } from "../repositories/registration.repository"

/**
 * The players on an event's roster, and the Golf Genius member ids on their slots: what the
 * Golf Genius integration and the reports read.
 */
@Injectable()
export class EventRosterService {
	constructor(
		@Inject(DrizzleService) private readonly drizzle: DrizzleService,
		@Inject(RegistrationRepository) private readonly repository: RegistrationRepository,
	) {}

	/** The event's registered players (Reserved slots with a player), with their fees. */
	async getRegisteredPlayers(eventId: number): Promise<RegisteredPlayer[]> {
		const rows = await this.repository.findRegisteredSlots(eventId)
		if (rows.length === 0) return []

		const players = new Map<number, RegisteredPlayer>()
		for (const row of rows) {
			players.set(row.slot.id, {
				slot: toRegistrationSlot(row.slot),
				player: toPlayer(row.player!),
				registration: toRegistration(row.registration!),
				course: row.course ? toCourse(row.course) : dummyCourse(),
				hole: row.hole ? toHole(row.hole) : dummyHole(),
				fees: [],
			})
		}

		const feeRows = await this.repository.findFeesWithEventFeeAndFeeType([...players.keys()])
		for (const { fee, eventFee, feeType } of feeRows) {
			if (!fee.registrationSlotId || !eventFee || !feeType) continue
			players
				.get(fee.registrationSlotId)
				?.fees.push(
					toRegistrationFeeWithEventFee({ fee, eventFee, feeType }) as CompleteRegistrationFee,
				)
		}

		return [...players.values()]
	}

	/** The event's players by the Golf Genius member id on their slot. */
	async getPlayerMapForEvent(eventId: number): Promise<PlayerMap> {
		const rows = await this.repository.findSlotGgIds(eventId)
		const playerMap = new Map<string, PlayerRecord>()
		for (const { ggId, ...record } of rows) {
			if (ggId) playerMap.set(ggId, record)
		}
		return playerMap
	}

	/**
	 * Record a slot's Golf Genius member id, and take that id off every other slot of the event.
	 * After a move or swap the old slot still holds it, and results would map to the wrong player.
	 */
	async assignSlotGgId(eventId: number, slotId: number, ggId: string): Promise<void> {
		await this.drizzle.db.transaction(async (tx) => {
			await this.repository.clearSlotGgId(eventId, ggId, slotId, tx)
			await this.repository.setSlotGgId(slotId, ggId, tx)
		})
	}

	/** Forget a Golf Genius member id removed from the event's roster. */
	async clearSlotGgId(eventId: number, ggId: string): Promise<void> {
		await this.repository.clearSlotGgId(eventId, ggId)
	}
}
