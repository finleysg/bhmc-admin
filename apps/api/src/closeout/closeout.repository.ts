import { and, count, eq, inArray, lte, sql } from "drizzle-orm"
import type { MySql2Database } from "drizzle-orm/mysql2"

import { Inject, Injectable, NotFoundException } from "@nestjs/common"
import type { IntegrationActionName } from "@repo/domain/types"

import {
	DrizzleService,
	event,
	integrationLog,
	toDbString,
	tournament,
	tournamentResult,
} from "../database"

import type { CloseoutSnapshot } from "./closeout"

const ACTIONS: IntegrationActionName[] = [
	"Import Scores",
	"Import Points",
	"Import Results",
	"Import Low Scores",
	"Import Champions",
	"Close Event",
]

/** Why a run failed, from what it logged: `{ error }` from jobs, `{ message }` otherwise. */
function failureMessage(details: string | null): string {
	try {
		const d = JSON.parse(details ?? "") as { error?: unknown; message?: unknown }
		const message = typeof d.error === "string" ? d.error : d.message
		if (typeof message === "string" && message) {
			return message.length > 200 ? `${message.slice(0, 200)}…` : message
		}
	} catch {
		// fall through
	}
	return "See the integration log."
}

/** Loads what closeout judges for one event, from the database. */
@Injectable()
export class CloseoutRepository {
	constructor(@Inject(DrizzleService) private readonly drizzle: DrizzleService) {}

	async loadSnapshot(eventId: number): Promise<CloseoutSnapshot> {
		const db = this.drizzle.db
		const [evt] = await db.select().from(event).where(eq(event.id, eventId))
		if (!evt) throw new NotFoundException(`Event ${eventId} not found`)

		const [tournaments, logs, [{ pending }]] = await Promise.all([
			db
				.select({ format: tournament.format })
				.from(tournament)
				.where(eq(tournament.eventId, eventId)),
			db
				.select({
					actionName: integrationLog.actionName,
					actionDate: integrationLog.actionDate,
					finishedAt: integrationLog.finishedAt,
					status: integrationLog.status,
					details: integrationLog.details,
				})
				.from(integrationLog)
				.where(
					and(
						eq(integrationLog.eventId, eventId),
						inArray(integrationLog.actionName, ACTIONS),
						inArray(integrationLog.status, ["complete", "error"]),
					),
				),
			db
				.select({ pending: count() })
				.from(tournamentResult)
				.innerJoin(tournament, eq(tournamentResult.tournamentId, tournament.id))
				.where(and(eq(tournament.eventId, eventId), eq(tournamentResult.payoutStatus, "Pending"))),
		])

		// Jobs log when they start and when they finish: a run's results are as fresh as its finish.
		// One-step actions and older rows have no finish time, so their start stands in for it.
		const finished = logs
			.map((l) => ({ ...l, at: (l.finishedAt ?? l.actionDate).toISOString() }))
			.sort((a, b) => b.at.localeCompare(a.at))

		const runs: CloseoutSnapshot["runs"] = {}
		const failures: CloseoutSnapshot["failures"] = {}
		for (const action of ACTIONS) {
			const mine = finished.filter((l) => l.actionName === action)
			const completed = mine.find((l) => l.status === "complete")
			if (completed) runs[action] = { at: completed.at, details: completed.details }
			// Newest first: a failure counts only if nothing completed after it.
			const latest = mine[0]
			if (latest?.status === "error") {
				failures[action] = { at: latest.at, message: failureMessage(latest.details) }
			}
		}

		return {
			event: {
				id: evt.id,
				name: evt.name,
				eventType: evt.eventType,
				status: evt.status,
				startType: evt.startType,
				startDate: evt.startDate,
			},
			tournamentFormats: tournaments.map((t) => t.format),
			runs,
			failures,
			pendingPayouts: pending,
		}
	}

	/** Events whose results were last imported (finished) at or before `cutoff`. */
	async eventsWithResultsImportedBy(
		cutoff: Date,
	): Promise<{ id: number; name: string; startDate: string }[]> {
		const finished = sql<Date>`max(coalesce(${integrationLog.finishedAt}, ${integrationLog.actionDate}))`
		return this.drizzle.db
			.select({ id: event.id, name: event.name, startDate: event.startDate })
			.from(integrationLog)
			.innerJoin(event, eq(event.id, integrationLog.eventId))
			.where(
				and(eq(integrationLog.actionName, "Import Results"), eq(integrationLog.status, "complete")),
			)
			.groupBy(event.id, event.name, event.startDate)
			.having(lte(finished, cutoff))
			.orderBy(event.startDate)
	}

	async countTournaments(tx: MySql2Database, eventId: number): Promise<number> {
		const [{ n }] = await tx
			.select({ n: count() })
			.from(tournament)
			.where(eq(tournament.eventId, eventId))
		return n
	}

	/**
	 * Confirms the event's Pending results (locking them first) and returns how many. Results
	 * already Confirmed or Paid are left as they are.
	 */
	async confirmPendingPayouts(tx: MySql2Database, eventId: number): Promise<number> {
		const rows = await tx
			.select({ id: tournamentResult.id })
			.from(tournamentResult)
			.innerJoin(tournament, eq(tournamentResult.tournamentId, tournament.id))
			.where(and(eq(tournament.eventId, eventId), eq(tournamentResult.payoutStatus, "Pending")))
			.for("update")
		if (rows.length === 0) return 0
		await tx
			.update(tournamentResult)
			.set({ payoutStatus: "Confirmed", payoutDate: toDbString(new Date()) })
			.where(
				inArray(
					tournamentResult.id,
					rows.map((r) => r.id),
				),
			)
		return rows.length
	}
}
