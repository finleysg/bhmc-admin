import { and, asc, desc, eq, gt, inArray, isNull, lte, or, sql, sum } from "drizzle-orm"
import type { MySql2Database } from "drizzle-orm/mysql2"

import { Inject, Injectable } from "@nestjs/common"
import { type PayoutMethod, PayoutStatusChoices, type PayoutStatusValue } from "@repo/domain/types"

import { fromMysqlDatetime } from "../common"
import {
	adminAuditEntry,
	authUser,
	DrizzleService,
	event,
	payoutSnooze,
	player,
	toDbString,
	tournament,
	tournamentResult,
} from "../database"

export interface PayoutRow {
	id: number
	playerId: number
	playerName: string
	playerEmail: string
	method: string | null
	status: string | null
	amount: number
}

const won = sql`${tournamentResult.amount} > 0`

@Injectable()
export class PayoutsRepository {
	constructor(@Inject(DrizzleService) private readonly drizzle: DrizzleService) {}

	/** Each event's payouts in a season, totaled by method and status. */
	async totalsBySeason(season: number) {
		return this.drizzle.db
			.select({
				eventId: event.id,
				eventName: event.name,
				startDate: event.startDate,
				method: tournamentResult.payoutType,
				status: tournamentResult.payoutStatus,
				total: sum(tournamentResult.amount),
			})
			.from(tournamentResult)
			.innerJoin(tournament, eq(tournamentResult.tournamentId, tournament.id))
			.innerJoin(event, eq(tournament.eventId, event.id))
			.where(
				and(
					eq(event.season, season),
					inArray(tournamentResult.payoutType, ["Credit", "Cash"]),
					won,
				),
			)
			.groupBy(
				event.id,
				event.name,
				event.startDate,
				tournamentResult.payoutType,
				tournamentResult.payoutStatus,
			)
			.orderBy(desc(event.startDate), desc(event.id))
	}

	async rowsForEvent(eventId: number): Promise<PayoutRow[]> {
		return this.select(this.drizzle.db, and(eq(tournament.eventId, eventId), won))
	}

	/**
	 * The event's payouts of one method, locked until the transaction ends. The locking read also
	 * sees what a change it waited for committed.
	 */
	async lockRows(tx: MySql2Database, eventId: number, method: PayoutMethod): Promise<PayoutRow[]> {
		return this.select(
			tx,
			and(eq(tournament.eventId, eventId), eq(tournamentResult.payoutType, method), won),
			true,
		)
	}

	private async select(
		db: MySql2Database,
		where: ReturnType<typeof and>,
		lock = false,
	): Promise<PayoutRow[]> {
		const query = db
			.select({
				id: tournamentResult.id,
				playerId: player.id,
				firstName: player.firstName,
				lastName: player.lastName,
				playerEmail: player.email,
				method: tournamentResult.payoutType,
				status: tournamentResult.payoutStatus,
				amount: tournamentResult.amount,
			})
			.from(tournamentResult)
			.innerJoin(tournament, eq(tournamentResult.tournamentId, tournament.id))
			.innerJoin(player, eq(tournamentResult.playerId, player.id))
			.where(where)
			.orderBy(asc(player.lastName), asc(player.firstName), asc(player.id))
		const rows = await (lock ? query.for("update") : query)
		return rows.map(({ firstName, lastName, ...r }) => ({
			...r,
			playerName: `${firstName} ${lastName}`,
			amount: Number(r.amount),
		}))
	}

	async setStatus(tx: MySql2Database, ids: number[], status: PayoutStatusValue): Promise<void> {
		await tx
			.update(tournamentResult)
			.set({ payoutStatus: status, payoutDate: toDbString(new Date()) })
			.where(inArray(tournamentResult.id, ids))
	}

	/**
	 * Events with Confirmed payouts of a method confirmed at or before `cutoff`, leaving out those
	 * whose reminders are put off past `today` (YYYY-MM-DD).
	 */
	async owedSince(method: PayoutMethod, cutoff: Date, today: string) {
		return this.drizzle.db
			.select({
				eventId: event.id,
				eventName: event.name,
				startDate: event.startDate,
				total: sum(tournamentResult.amount),
			})
			.from(tournamentResult)
			.innerJoin(tournament, eq(tournamentResult.tournamentId, tournament.id))
			.innerJoin(event, eq(tournament.eventId, event.id))
			.leftJoin(
				payoutSnooze,
				and(eq(payoutSnooze.eventId, event.id), eq(payoutSnooze.payoutType, method)),
			)
			.where(
				and(
					eq(tournamentResult.payoutType, method),
					eq(tournamentResult.payoutStatus, PayoutStatusChoices.CONFIRMED),
					lte(tournamentResult.payoutDate, toDbString(cutoff)),
					or(isNull(payoutSnooze.id), lte(payoutSnooze.remindOn, today)),
					won,
				),
			)
			.groupBy(event.id, event.name, event.startDate)
			.orderBy(asc(event.startDate), asc(event.id))
	}

	/** Until when each method's reminders are put off, if past `today`. */
	async snoozes(eventId: number, today: string) {
		return this.drizzle.db
			.select({ method: payoutSnooze.payoutType, remindOn: payoutSnooze.remindOn })
			.from(payoutSnooze)
			.where(and(eq(payoutSnooze.eventId, eventId), gt(payoutSnooze.remindOn, today)))
	}

	async snooze(
		tx: MySql2Database,
		eventId: number,
		payoutType: PayoutMethod,
		remindOn: string,
		snoozedById: number,
	): Promise<void> {
		const values = { remindOn, snoozedById, snoozedAt: toDbString(new Date()) }
		await tx
			.insert(payoutSnooze)
			.values({ eventId, payoutType, ...values })
			.onDuplicateKeyUpdate({ set: values })
	}

	async clearSnooze(tx: MySql2Database, eventId: number, method: PayoutMethod): Promise<void> {
		await tx
			.delete(payoutSnooze)
			.where(and(eq(payoutSnooze.eventId, eventId), eq(payoutSnooze.payoutType, method)))
	}

	/** Who last made an audited change of this kind to the event, and when. */
	async lastChange(eventId: number, operation: string): Promise<{ by: string; at: string } | null> {
		const [row] = await this.drizzle.db
			.select({
				at: adminAuditEntry.createdAt,
				firstName: authUser.firstName,
				lastName: authUser.lastName,
			})
			.from(adminAuditEntry)
			.innerJoin(authUser, eq(adminAuditEntry.actorId, authUser.id))
			.where(and(eq(adminAuditEntry.eventId, eventId), eq(adminAuditEntry.operation, operation)))
			.orderBy(desc(adminAuditEntry.id))
			.limit(1)
		return row ? { by: `${row.firstName} ${row.lastName}`, at: fromMysqlDatetime(row.at) } : null
	}
}
