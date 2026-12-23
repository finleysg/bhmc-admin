import { and, count, eq, inArray } from "drizzle-orm"

import { EventTypeChoices, PayoutStatusChoices } from "@repo/domain/types"

import { Inject, Injectable } from "@nestjs/common"

import {
	DrizzleService,
	event,
	eventFee,
	eventSession,
	eventSessionFee,
	feeType,
	round,
	tournament,
	tournamentPoints,
	tournamentResult,
	type EventRow,
	type EventFeeRow,
	type EventSessionRow,
	type EventSessionFeeRow,
	type FeeTypeRow,
	type RoundRow,
	type TournamentRow,
	type TournamentPointsInsert,
	type TournamentResultInsert,
	type RoundInsert,
	type TournamentInsert,
} from "../database"

const UNSETTLED: string[] = [PayoutStatusChoices.PENDING, PayoutStatusChoices.CONFIRMED]

/** A tournament's payouts are posted or delivered, so its results can't be replaced. */
export class SettledPayoutsError extends Error {
	constructor() {
		super(
			"Its payouts are already posted or delivered, so its results were kept and not imported again. To replace them, a superuser must reverse the payouts first.",
		)
	}
}

@Injectable()
export class EventsRepository {
	constructor(@Inject(DrizzleService) private drizzle: DrizzleService) {}

	// events_event
	async findEventById(eventId: number): Promise<EventRow> {
		const [evt] = await this.drizzle.db.select().from(event).where(eq(event.id, eventId)).limit(1)
		if (!evt) {
			throw new Error(`No event found with id ${eventId}`)
		}
		return evt
	}

	async existsById(eventId: number): Promise<boolean> {
		const result = await this.drizzle.db
			.select({ count: count() })
			.from(event)
			.where(eq(event.id, eventId))
		return result[0].count > 0
	}

	async findEventsByDate(date: string): Promise<EventRow[]> {
		return this.drizzle.db.select().from(event).where(eq(event.startDate, date))
	}

	async findEventsBySeason(season: number): Promise<EventRow[]> {
		return this.drizzle.db.select().from(event).where(eq(event.season, season))
	}

	async findSeasonRegistrationEvent(season: number): Promise<EventRow | undefined> {
		const [result] = await this.drizzle.db
			.select()
			.from(event)
			.where(
				and(eq(event.season, season), eq(event.eventType, EventTypeChoices.SEASON_REGISTRATION)),
			)
			.limit(1)
		return result
	}

	async updateEvent(id: number, data: Partial<EventRow>) {
		await this.drizzle.db.update(event).set(data).where(eq(event.id, id))
		return this.findEventById(id)
	}

	// events_event_fees
	async listEventFeesByEvent(
		id: number,
	): Promise<{ eventFee: EventFeeRow; feeType: FeeTypeRow }[]> {
		return this.drizzle.db
			.select({ eventFee: eventFee, feeType: feeType })
			.from(eventFee)
			.innerJoin(feeType, eq(eventFee.feeTypeId, feeType.id))
			.where(eq(eventFee.eventId, id))
	}

	// events_round
	async createRound(data: RoundInsert): Promise<RoundRow> {
		const [result] = await this.drizzle.db.insert(round).values(data)
		return this.findRoundById(Number(result.insertId))
	}

	async updateRound(id: number, data: Partial<RoundInsert>): Promise<RoundRow> {
		await this.drizzle.db.update(round).set(data).where(eq(round.id, id))
		return this.findRoundById(id)
	}

	async findRoundById(id: number): Promise<RoundRow> {
		const [rnd] = await this.drizzle.db.select().from(round).where(eq(round.id, id)).limit(1)
		if (!rnd) {
			throw new Error(`No round found with id ${id}`)
		}
		return rnd
	}

	async findRoundsByEventId(eventId: number): Promise<RoundRow[]> {
		return this.drizzle.db.select().from(round).where(eq(round.eventId, eventId))
	}

	// events_tournament
	async createTournament(data: TournamentInsert): Promise<TournamentRow> {
		const [result] = await this.drizzle.db.insert(tournament).values(data)
		return this.findTournamentById(Number(result.insertId))
	}

	async updateTournament(id: number, data: Partial<TournamentInsert>): Promise<TournamentRow> {
		await this.drizzle.db.update(tournament).set(data).where(eq(tournament.id, id))
		return this.findTournamentById(id)
	}

	async findTournamentById(id: number): Promise<TournamentRow> {
		const [tourney] = await this.drizzle.db
			.select()
			.from(tournament)
			.where(eq(tournament.id, id))
			.limit(1)
		if (!tourney) {
			throw new Error(`No tournament found with id ${id}`)
		}
		return tourney
	}

	async findTournamentsByEventId(eventId: number): Promise<TournamentRow[]> {
		return this.drizzle.db.select().from(tournament).where(eq(tournament.eventId, eventId))
	}

	/** Deletes a tournament's results, unless any have been paid (SettledPayoutsError). */
	async deleteTournamentResults(tournamentId: number): Promise<void> {
		await this.drizzle.db.transaction(async (tx) => {
			const rows = await tx
				.select({ status: tournamentResult.payoutStatus })
				.from(tournamentResult)
				.where(eq(tournamentResult.tournamentId, tournamentId))
				.for("update")
			if (rows.some((r) => r.status && !UNSETTLED.includes(r.status))) {
				throw new SettledPayoutsError()
			}
			await tx.delete(tournamentResult).where(eq(tournamentResult.tournamentId, tournamentId))
		})
	}

	async deleteTournamentPoints(tournamentId: number): Promise<void> {
		await this.drizzle.db
			.delete(tournamentPoints)
			.where(eq(tournamentPoints.tournamentId, tournamentId))
	}

	async insertTournamentPoints(points: TournamentPointsInsert[]): Promise<void> {
		if (points.length > 0) {
			await this.drizzle.db.insert(tournamentPoints).values(points)
		}
	}

	async insertTournamentResults(results: TournamentResultInsert[]): Promise<void> {
		if (results.length > 0) {
			await this.drizzle.db.insert(tournamentResult).values(results)
		}
	}

	// events_eventsession
	async findSessionsByEventId(eventId: number): Promise<EventSessionRow[]> {
		return this.drizzle.db
			.select()
			.from(eventSession)
			.where(eq(eventSession.eventId, eventId))
			.orderBy(eventSession.displayOrder)
	}

	async findSessionFeesBySessionIds(sessionIds: number[]): Promise<EventSessionFeeRow[]> {
		if (sessionIds.length === 0) return []
		return this.drizzle.db
			.select()
			.from(eventSessionFee)
			.where(inArray(eventSessionFee.sessionId, sessionIds))
	}
}
