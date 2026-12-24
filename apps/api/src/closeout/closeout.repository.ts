import { and, asc, count, eq, inArray, isNull, like, lte, sql, sum, type SQL } from "drizzle-orm"
import type { MySql2Database } from "drizzle-orm/mysql2"

import { Inject, Injectable, NotFoundException } from "@nestjs/common"
import {
	type ChampionView,
	type DocumentTypeCode,
	type IntegrationActionName,
	type LowScoreView,
	TournamentFormatChoices,
} from "@repo/domain/types"

import { fromMysqlDatetime } from "../common"

import {
	directPayment,
	champion,
	course,
	document,
	DrizzleService,
	event,
	eventCourses,
	eventFee,
	feeType,
	integrationLog,
	libraryFile,
	libraryFileVersion,
	libraryPublication,
	lowScore,
	payment,
	player,
	registrationFee,
	toDbString,
	tournament,
	tournamentResult,
} from "../database"

import type { CloseoutSnapshot } from "./closeout"
import type { PdfTournament, ResultsPdfInput } from "./results-pdf"

const RESULTS: DocumentTypeCode = "R"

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
			resultsPostedAt: await this.resultsPostedAt(eventId),
			resultsPdf: false,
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
			skins: await this.skinsMoney(eventId),
		}
	}

	/** What the event's skins tournaments pay out, and the skins fees players paid, and its direct payments. */
	private async skinsMoney(eventId: number): Promise<CloseoutSnapshot["skins"]> {
		const db = this.drizzle.db
		const [[out], [collected], [direct]] = await Promise.all([
			db
				.select({ total: sum(tournamentResult.amount) })
				.from(tournamentResult)
				.innerJoin(tournament, eq(tournamentResult.tournamentId, tournament.id))
				.where(
					and(
						eq(tournament.eventId, eventId),
						eq(tournament.format, TournamentFormatChoices.SKINS),
					),
				),
			db
				.select({ total: sum(registrationFee.amount) })
				.from(registrationFee)
				.innerJoin(payment, eq(registrationFee.paymentId, payment.id))
				.innerJoin(eventFee, eq(registrationFee.eventFeeId, eventFee.id))
				.innerJoin(feeType, eq(eventFee.feeTypeId, feeType.id))
				.where(
					and(
						eq(eventFee.eventId, eventId),
						eq(payment.confirmed, 1),
						eq(registrationFee.isPaid, 1),
						like(feeType.name, "%skin%"),
					),
				),
			db
				.select({ total: sum(directPayment.amount) })
				.from(directPayment)
				.where(and(eq(directPayment.eventId, eventId), isNull(directPayment.voidedAt))),
		])
		return {
			paidOut: Number(out?.total ?? 0),
			collected: Number(collected?.total ?? 0),
			direct: Number(direct?.total ?? 0),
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

	/**
	 * When the event's Results document was last posted: a published library file (dated by its
	 * current version's upload) or a legacy document.
	 */
	private async resultsPostedAt(eventId: number): Promise<string | null> {
		const db = this.drizzle.db
		const [legacy, library] = await Promise.all([
			db
				.select({ at: document.lastUpdate })
				.from(document)
				.where(and(eq(document.eventId, eventId), eq(document.documentType, RESULTS))),
			db
				.select({ at: libraryFileVersion.uploadedAt })
				.from(libraryPublication)
				.innerJoin(libraryFile, eq(libraryFile.id, libraryPublication.fileId))
				.innerJoin(libraryFileVersion, eq(libraryFileVersion.id, libraryFile.currentVersionId))
				.where(
					and(
						eq(libraryPublication.eventId, eventId),
						eq(libraryPublication.documentType, RESULTS),
						isNull(libraryFile.deletedAt),
					),
				),
		])
		const dates = [...legacy, ...library].map((d) => fromMysqlDatetime(d.at)).sort()
		return dates.at(-1) ?? null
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
	 * already Confirmed, Posted, or Delivered are left as they are.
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

	/** A season's low scores on each course, gross and net, with who holds them. */
	async lowScores(season: number): Promise<LowScoreView[]> {
		const rows = await this.drizzle.db
			.select({ lowScore, firstName: player.firstName, lastName: player.lastName })
			.from(lowScore)
			.innerJoin(player, eq(player.id, lowScore.playerId))
			.where(eq(lowScore.season, season))
			.orderBy(asc(lowScore.courseName), asc(lowScore.isNet), asc(lowScore.score))
		return rows.map(({ lowScore: l, firstName, lastName }) => ({
			id: l.id,
			season: l.season,
			courseName: l.courseName,
			isNet: Boolean(l.isNet),
			score: l.score,
			playerId: l.playerId,
			playerName: `${firstName} ${lastName}`,
		}))
	}

	/** Champions for a season, an event, or both, with who won. */
	async champions(filter: { season?: number; eventId?: number }): Promise<ChampionView[]> {
		const where: SQL[] = []
		if (filter.season !== undefined) where.push(eq(champion.season, filter.season))
		if (filter.eventId !== undefined) where.push(eq(champion.eventId, filter.eventId))
		const rows = await this.drizzle.db
			.select({ champion, firstName: player.firstName, lastName: player.lastName })
			.from(champion)
			.innerJoin(player, eq(player.id, champion.playerId))
			.where(and(...where))
			.orderBy(asc(champion.eventName), asc(champion.flight), asc(champion.isNet))
		return rows.map(({ champion: c, firstName, lastName }) => ({
			id: c.id,
			season: c.season,
			eventId: c.eventId,
			eventName: c.eventName,
			flight: c.flight,
			isNet: Boolean(c.isNet),
			score: c.score,
			playerId: c.playerId,
			playerName: `${firstName} ${lastName}`,
			teamId: c.teamId,
		}))
	}

	/** What the results PDF is made from: the event, its courses, and every tournament's results. */
	async resultsPdfInput(eventId: number): Promise<ResultsPdfInput> {
		const db = this.drizzle.db
		const [evt] = await db.select().from(event).where(eq(event.id, eventId))
		if (!evt) throw new NotFoundException(`Event ${eventId} not found`)

		const [courses, tournaments, results] = await Promise.all([
			db
				.select({ name: course.name, color: course.color })
				.from(eventCourses)
				.innerJoin(course, eq(course.id, eventCourses.courseId))
				.where(eq(eventCourses.eventId, eventId))
				.orderBy(asc(course.name)),
			db
				.select({
					id: tournament.id,
					name: tournament.name,
					format: tournament.format,
					isNet: tournament.isNet,
				})
				.from(tournament)
				.where(eq(tournament.eventId, eventId))
				.orderBy(asc(tournament.id)),
			db
				.select({
					tournamentId: tournamentResult.tournamentId,
					flight: tournamentResult.flight,
					position: tournamentResult.position,
					score: tournamentResult.score,
					amount: tournamentResult.amount,
					summary: tournamentResult.summary,
					teamId: tournamentResult.teamId,
					firstName: player.firstName,
					lastName: player.lastName,
				})
				.from(tournamentResult)
				.innerJoin(tournament, eq(tournament.id, tournamentResult.tournamentId))
				.innerJoin(player, eq(player.id, tournamentResult.playerId))
				.where(eq(tournament.eventId, eventId))
				.orderBy(
					asc(tournamentResult.flight),
					asc(tournamentResult.position),
					// Teammates together, even when teams tie on position.
					asc(tournamentResult.teamId),
					asc(tournamentResult.summary),
				),
		])

		return {
			event: {
				name: evt.name,
				startDate: evt.startDate,
				eventType: evt.eventType,
				teamSize: evt.teamSize,
			},
			courses: courses.map((c) => c.name),
			courseColors: Object.fromEntries(courses.map((c) => [c.name, c.color])),
			tournaments: tournaments.map((t): PdfTournament => ({
				name: t.name,
				format: t.format,
				isNet: Boolean(t.isNet),
				rows: results
					.filter((r) => r.tournamentId === t.id)
					.map((r) => ({
						flight: r.flight,
						position: r.position,
						playerName: `${r.firstName} ${r.lastName}`,
						score: r.score,
						amount: Number(r.amount),
						summary: r.summary,
						teamId: r.teamId,
					})),
			})),
		}
	}
}
