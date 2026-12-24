import {
	BadRequestException,
	ConflictException,
	ForbiddenException,
	Inject,
	Injectable,
	Logger,
	NotFoundException,
} from "@nestjs/common"
import { clubWallClock, parseLocalDate } from "@repo/domain/functions"
import {
	type EventPayouts,
	type EventPayoutTotals,
	type PayoutGroup,
	type PayoutMethod,
	PayoutStatusChoices,
	type PayoutStatusValue,
	type PlayerPayout,
} from "@repo/domain/types"
import { z } from "zod"

import { AuditService, type AuditContext } from "../audit"
import { CloseoutService } from "../closeout"
import { parseBody } from "../common"
import { DrizzleService } from "../database"
import { EventsRepository } from "../events/events.repository"
import { MailService } from "../mail/mail.service"

import { PayoutsRepository, type PayoutRow } from "./payouts.repository"

const { PENDING, CONFIRMED, POSTED, DELIVERED } = PayoutStatusChoices

/** The final status of each kind of payout, and the audit operations that set and undo it. */
const SETTLEMENT = {
	Credit: {
		status: POSTED,
		settle: "payouts.credit.post",
		reverse: "payouts.credit.reverse",
		snooze: "payouts.credit.snooze",
	},
	Cash: {
		status: DELIVERED,
		settle: "payouts.cash.deliver",
		reverse: "payouts.cash.reverse",
		snooze: "payouts.cash.snooze",
	},
} as const satisfies Record<
	PayoutMethod,
	{ status: PayoutStatusValue; settle: string; reverse: string; snooze: string }
>

const method = z.enum(["Credit", "Cash"])
/** `notify: false` marks them without emailing the players: superusers only, for old payouts. */
const settleSchema = z.object({ method, notify: z.boolean().default(true) })
const reverseSchema = z.object({
	method,
	reason: z.string().trim().min(5, "Give a reason for the reversal").max(500),
})

const snoozeSchema = z.object({ method, days: z.number().int().min(1).max(60) })

const ORDER: PayoutStatusValue[] = [PENDING, CONFIRMED, POSTED, DELIVERED]
const statusOf = (status: string | null): PayoutStatusValue =>
	ORDER.find((s) => s === status) ?? PENDING
/** The status furthest from settled. */
const least = (statuses: PayoutStatusValue[]): PayoutStatusValue =>
	ORDER.find((s) => statuses.includes(s)) ?? PENDING
const total = (rows: { amount: number }[]) =>
	Math.round(rows.reduce((sum, r) => sum + r.amount, 0) * 100) / 100

const clubToday = () => clubWallClock(new Date().toISOString()).date

interface PlayerTotal extends PlayerPayout {
	email: string
}

/** Each player's winnings added together, in the order of the rows. */
function byPlayer(rows: PayoutRow[]): PlayerTotal[] {
	const players = new Map<number, PayoutRow[]>()
	for (const row of rows) players.set(row.playerId, [...(players.get(row.playerId) ?? []), row])
	return [...players.values()].map((mine) => ({
		playerId: mine[0].playerId,
		playerName: mine[0].playerName,
		email: mine[0].playerEmail,
		amount: total(mine),
		status: least(mine.map((r) => statusOf(r.status))),
	}))
}

/**
 * Settling an event's payouts: credit is Posted in the pro shop's system, cash is Delivered to
 * the pro shop. Settled is final: results with settled payouts can't be imported over, and only
 * a superuser can reverse it, with a reason. Who settled them and when is the audit entry.
 */
@Injectable()
export class PayoutsService {
	private readonly logger = new Logger(PayoutsService.name)

	constructor(
		@Inject(PayoutsRepository) private readonly repository: PayoutsRepository,
		@Inject(EventsRepository) private readonly events: EventsRepository,
		@Inject(CloseoutService) private readonly closeout: CloseoutService,
		@Inject(DrizzleService) private readonly drizzle: DrizzleService,
		@Inject(AuditService) private readonly audit: AuditService,
		@Inject(MailService) private readonly mail: MailService,
	) {}

	/** The season's events with payouts, newest first. */
	async forSeason(season: number): Promise<EventPayoutTotals[]> {
		const events = new Map<number, EventPayoutTotals>()
		for (const row of await this.repository.totalsBySeason(season)) {
			const { eventId, eventName, startDate } = row
			const evt = events.get(eventId) ?? { eventId, eventName, startDate, credit: null, cash: null }
			const key = row.method === "Cash" ? "cash" : "credit"
			const soFar = evt[key]
			const status = statusOf(row.status)
			evt[key] = {
				status: soFar ? least([soFar.status, status]) : status,
				total: total([{ amount: soFar?.total ?? 0 }, { amount: Number(row.total) }]),
			}
			events.set(eventId, evt)
		}
		return [...events.values()]
	}

	async forEvent(eventId: number): Promise<EventPayouts> {
		const evt = await this.findEvent(eventId)
		const rows = await this.repository.rowsForEvent(eventId)
		const snoozes = await this.repository.snoozes(eventId, clubToday())
		const groups: PayoutGroup[] = []
		for (const kind of method.options) {
			const mine = rows.filter((r) => r.method === kind)
			if (mine.length === 0) continue
			const status = least(mine.map((r) => statusOf(r.status)))
			const settled = mine.some((r) => r.status === SETTLEMENT[kind].status)
			groups.push({
				method: kind,
				status,
				total: total(mine),
				readyTotal: total(mine.filter((r) => r.status === CONFIRMED)),
				settled: settled
					? await this.repository.lastChange(eventId, SETTLEMENT[kind].settle)
					: null,
				remindOn: snoozes.find((s) => s.method === kind)?.remindOn ?? null,
				players: byPlayer(mine).map(({ playerId, playerName, amount, status }) => ({
					playerId,
					playerName,
					amount,
					status,
				})),
			})
		}
		const close = (await this.closeout.forEvent(eventId)).steps.find((s) => s.key === "close")
		return {
			eventId,
			eventName: evt.name,
			startDate: evt.startDate,
			groups,
			warnings: close?.warnings ?? [],
		}
	}

	/**
	 * Marks the event's Confirmed payouts of one method Posted or Delivered, and emails the
	 * players paid. Refused while any are Pending (close the event first). After more results are
	 * imported and confirmed, only the new ones are settled.
	 */
	async settle(
		eventId: number,
		body: unknown,
		context: AuditContext,
		isSuperuser: boolean,
	): Promise<EventPayouts> {
		const { method: kind, notify } = parseBody(settleSchema, body)
		if (!notify && !isSuperuser) {
			throw new ForbiddenException("Only a superuser can mark payouts without emailing the players")
		}
		const evt = await this.findEvent(eventId)
		const { status, settle } = SETTLEMENT[kind]
		const what = `${kind.toLowerCase()} payouts`

		const settled = await this.drizzle.db.transaction(async (tx) => {
			const rows = await this.repository.lockRows(tx, eventId, kind)
			if (rows.length === 0) throw new BadRequestException(`The event has no ${what}`)
			if (rows.some((r) => statusOf(r.status) === PENDING)) {
				throw new BadRequestException(
					`Some ${what} are still Pending. Close the event first, which makes its results final.`,
				)
			}
			const ready = rows.filter((r) => r.status === CONFIRMED)
			if (ready.length === 0) {
				throw new ConflictException(`The ${what} are already marked ${status}`)
			}
			await this.repository.setStatus(
				tx,
				ready.map((r) => r.id),
				status,
			)
			await this.repository.clearSnooze(tx, eventId, kind)
			await this.audit.record(tx, context, {
				operation: settle,
				entityType: "event",
				entityId: eventId,
				eventId,
				before: { status: CONFIRMED },
				after: { status, payouts: ready.length, total: total(ready), playersEmailed: notify },
			})
			return ready
		})

		if (!notify) return this.forEvent(eventId)

		// Sent after the change is saved, without holding up the response.
		const date = parseLocalDate(evt.startDate).toLocaleDateString("en-US", {
			weekday: "long",
			month: "long",
			day: "numeric",
			year: "numeric",
		})
		const recipients = byPlayer(settled).map((p) => ({
			playerName: p.playerName,
			playerEmail: p.email,
			totalAmount: p.amount,
			payoutType: kind,
		}))
		void this.mail.sendPayoutNotification(evt.name, date, recipients).catch((error) => {
			this.logger.error(`Payout notifications for event ${eventId} failed`, error)
		})
		return this.forEvent(eventId)
	}

	/** Puts off everyone's reminders about the Confirmed payouts of one method for some days. */
	async snooze(eventId: number, body: unknown, context: AuditContext): Promise<EventPayouts> {
		const { method: kind, days } = parseBody(snoozeSchema, body)
		await this.findEvent(eventId)
		const until = new Date(`${clubToday()}T00:00:00Z`)
		until.setUTCDate(until.getUTCDate() + days)
		const remindOn = until.toISOString().slice(0, 10)
		await this.drizzle.db.transaction(async (tx) => {
			const rows = await this.repository.lockRows(tx, eventId, kind)
			if (!rows.some((r) => r.status === CONFIRMED)) {
				throw new ConflictException(
					`No ${kind.toLowerCase()} payouts are waiting, so there is nothing to be reminded of`,
				)
			}
			await this.repository.snooze(tx, eventId, kind, remindOn, context.actorId)
			await this.audit.record(tx, context, {
				operation: SETTLEMENT[kind].snooze,
				entityType: "event",
				entityId: eventId,
				eventId,
				before: {},
				after: { remindOn },
			})
		})
		return this.forEvent(eventId)
	}

	/** Returns settled payouts of one method to Confirmed. Superusers only; the reason is audited. */
	async reverse(eventId: number, body: unknown, context: AuditContext): Promise<EventPayouts> {
		const { method: kind, reason } = parseBody(reverseSchema, body)
		await this.findEvent(eventId)
		const { status, reverse } = SETTLEMENT[kind]
		await this.drizzle.db.transaction(async (tx) => {
			const rows = (await this.repository.lockRows(tx, eventId, kind)).filter(
				(r) => r.status === status,
			)
			if (rows.length === 0) {
				throw new ConflictException(`No ${kind.toLowerCase()} payouts are marked ${status}`)
			}
			await this.repository.setStatus(
				tx,
				rows.map((r) => r.id),
				CONFIRMED,
			)
			await this.audit.record(tx, context, {
				operation: reverse,
				entityType: "event",
				entityId: eventId,
				eventId,
				before: { status },
				after: { status: CONFIRMED, payouts: rows.length, total: total(rows), reason },
			})
		})
		return this.forEvent(eventId)
	}

	private async findEvent(eventId: number) {
		const evt = await this.events.findEventById(eventId)
		if (!evt) throw new NotFoundException(`Event ${eventId} not found`)
		return evt
	}
}
