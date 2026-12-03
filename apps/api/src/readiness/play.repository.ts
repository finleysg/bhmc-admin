import { and, count, desc, eq, gt, gte, inArray, isNotNull, isNull, lte, sql } from "drizzle-orm"

import { Inject, Injectable, NotFoundException } from "@nestjs/common"
import { type DocumentTypeCode, RegistrationStatusChoices } from "@repo/domain/types"

import { fromMysqlDatetime } from "../common"
import {
	document,
	DrizzleService,
	event,
	eventPairing,
	integrationLog,
	libraryFile,
	libraryFileVersion,
	libraryPublication,
	payment,
	player,
	registration,
	registrationChangeLog,
	registrationFee,
	registrationSlot,
	round,
	toDbString,
	tournament,
} from "../database"

import type { ChangeCounts, PlayRun, PlaySnapshot, TeesheetPlace } from "./play"

const DROPS = ["drop"]
const MOVES = ["move", "swap", "replace", "add_players", "admin_create"]
const FEES = ["update_fees", "refund"]
const TEE_TIMES: DocumentTypeCode = "T"
const FLIGHTS: DocumentTypeCode = "L"

/** Loads what Ready to Play judges for one event, from the database. */
@Injectable()
export class PlayRepository {
	constructor(@Inject(DrizzleService) private readonly drizzle: DrizzleService) {}

	async loadSnapshot(eventId: number): Promise<PlaySnapshot> {
		const db = this.drizzle.db
		const [evt] = await db.select().from(event).where(eq(event.id, eventId))
		if (!evt) throw new NotFoundException(`Event ${eventId} not found`)

		const rounds = await db
			.select({ roundNumber: round.roundNumber, tournaments: count(tournament.id) })
			.from(round)
			.leftJoin(tournament, eq(tournament.roundId, round.id))
			.where(eq(round.eventId, eventId))
			.groupBy(round.id, round.roundNumber)
			.orderBy(round.roundNumber)

		const runs = await db
			.select({
				actionName: integrationLog.actionName,
				actionDate: integrationLog.actionDate,
				details: integrationLog.details,
			})
			.from(integrationLog)
			.where(and(eq(integrationLog.eventId, eventId), eq(integrationLog.status, "complete")))
			.orderBy(desc(integrationLog.actionDate))
		const lastRun = (actionName: string): PlayRun | null => {
			const run = runs.find((r) => r.actionName === actionName)
			return run ? { at: run.actionDate.toISOString(), details: run.details } : null
		}
		const lastRosterSync = lastRun("Export Roster")
		const lastTeesheetImport = lastRun("Import Teesheet")

		const [{ registered }] = await db
			.select({ registered: count() })
			.from(registrationSlot)
			.where(
				and(
					eq(registrationSlot.eventId, eventId),
					eq(registrationSlot.status, RegistrationStatusChoices.RESERVED),
					isNotNull(registrationSlot.playerId),
				),
			)

		const [pairingRows, legacyDocs, libraryDocs] = await Promise.all([
			db
				.select({ teeTime: eventPairing.teeTime })
				.from(eventPairing)
				.where(eq(eventPairing.eventId, eventId)),
			db
				.select({ documentType: document.documentType, lastUpdate: document.lastUpdate })
				.from(document)
				.where(
					and(eq(document.eventId, eventId), inArray(document.documentType, [TEE_TIMES, FLIGHTS])),
				),
			// Documents published from the library (ADR 0007, amended), dated by the current
			// version's upload: renaming or moving a file doesn't make an old tee sheet current.
			db
				.select({
					documentType: libraryPublication.documentType,
					lastUpdate: libraryFileVersion.uploadedAt,
				})
				.from(libraryPublication)
				.innerJoin(libraryFile, eq(libraryFile.id, libraryPublication.fileId))
				.innerJoin(libraryFileVersion, eq(libraryFileVersion.id, libraryFile.currentVersionId))
				.where(
					and(
						eq(libraryPublication.eventId, eventId),
						isNull(libraryFile.deletedAt),
						inArray(libraryPublication.documentType, [TEE_TIMES, FLIGHTS]),
					),
				),
		])
		const docs = [...legacyDocs, ...libraryDocs]
		const teeSheets = docs
			.filter((d) => d.documentType === TEE_TIMES)
			.map((d) => fromMysqlDatetime(d.lastUpdate))
			.sort()

		return {
			event: {
				id: evt.id,
				eventType: evt.eventType,
				status: evt.status,
				startType: evt.startType,
				startDate: evt.startDate,
				rounds: evt.rounds,
				prioritySignupStart: evt.prioritySignupStart
					? fromMysqlDatetime(evt.prioritySignupStart)
					: null,
				signupStart: evt.signupStart ? fromMysqlDatetime(evt.signupStart) : null,
			},
			ggId: evt.ggId,
			rounds,
			lastSyncEvent: lastRun("Sync Event"),
			lastRosterSync,
			lastTeesheetImport,
			registeredPlayers: registered,
			changesSinceRosterSync: await this.changesSince(eventId, lastRosterSync),
			changesSinceTeesheetImport: await this.changesSince(eventId, lastTeesheetImport),
			pairings: {
				players: pairingRows.length,
				missingTeeTime: pairingRows.filter((p) => !p.teeTime.trim()).length,
			},
			documents: {
				teeSheetAt: teeSheets.at(-1) ?? null,
				flights: docs.filter((d) => d.documentType === FLIGHTS).length,
			},
		}
	}

	/** Registration changes after a run: change-log entries, plus players in new registrations. */
	private async changesSince(eventId: number, run: PlayRun | null): Promise<ChangeCounts> {
		const counts: ChangeCounts = { drops: 0, moves: 0, fees: 0 }
		if (!run) return counts
		const since = toDbString(new Date(run.at))

		const logged = await this.drizzle.db
			.select({ action: registrationChangeLog.action, n: count() })
			.from(registrationChangeLog)
			.where(
				and(
					eq(registrationChangeLog.eventId, eventId),
					gt(registrationChangeLog.createdDate, since),
				),
			)
			.groupBy(registrationChangeLog.action)
		for (const { action, n } of logged) {
			if (DROPS.includes(action)) counts.drops += n
			else if (MOVES.includes(action)) counts.moves += n
			else if (FEES.includes(action)) counts.fees += n
		}

		// Players signing themselves up aren't in the change log. A slot becomes registered when the
		// first payment covering it is confirmed, which can be after the registration was created
		// (and after a sync that skipped it while it awaited payment). Without a confirmed payment,
		// the registration's creation time stands in.
		const firstConfirmed = sql`(
			select min(${payment.confirmDate}) from ${registrationFee}
			inner join ${payment} on ${payment.id} = ${registrationFee.paymentId}
			where ${registrationFee.registrationSlotId} = ${registrationSlot.id} and ${payment.confirmed} = 1
		)`
		const [{ joined }] = await this.drizzle.db
			.select({ joined: count() })
			.from(registrationSlot)
			.innerJoin(registration, eq(registration.id, registrationSlot.registrationId))
			.where(
				and(
					eq(registrationSlot.eventId, eventId),
					eq(registrationSlot.status, RegistrationStatusChoices.RESERVED),
					isNotNull(registrationSlot.playerId),
					sql`coalesce(${firstConfirmed}, ${registration.createdDate}) > ${since}`,
				),
			)
		counts.moves += joined
		return counts
	}

	/** The imported pairings: each player's group and tee time, per round. */
	async importedPlaces(eventId: number): Promise<TeesheetPlace[]> {
		const rows = await this.drizzle.db
			.select({
				roundNumber: round.roundNumber,
				playerId: eventPairing.playerId,
				firstName: player.firstName,
				lastName: player.lastName,
				groupGgid: eventPairing.groupGgid,
				teeTime: eventPairing.teeTime,
			})
			.from(eventPairing)
			.innerJoin(round, eq(round.id, eventPairing.roundId))
			.innerJoin(player, eq(player.id, eventPairing.playerId))
			.where(eq(eventPairing.eventId, eventId))
		return rows.map((r) => ({
			roundNumber: r.roundNumber,
			playerId: r.playerId,
			name: `${r.firstName} ${r.lastName}`,
			groupGgid: r.groupGgid,
			teeTime: r.teeTime,
		}))
	}

	/** Ids, names, and dates of events played between two club dates (YYYY-MM-DD), inclusive. */
	async eventsPlayedBetween(
		from: string,
		to: string,
	): Promise<{ id: number; name: string; startDate: string }[]> {
		return this.drizzle.db
			.select({ id: event.id, name: event.name, startDate: event.startDate })
			.from(event)
			.where(and(gte(event.startDate, from), lte(event.startDate, to)))
	}

	/** The event's Golf Genius rounds, to read their live tee sheets. */
	async roundsWithGgIds(eventId: number): Promise<{ roundNumber: number; ggId: string }[]> {
		return this.drizzle.db
			.select({ roundNumber: round.roundNumber, ggId: round.ggId })
			.from(round)
			.where(eq(round.eventId, eventId))
	}
}
