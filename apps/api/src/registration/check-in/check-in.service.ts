import {
	BadGatewayException,
	BadRequestException,
	ConflictException,
	Inject,
	Injectable,
	Logger,
	NotFoundException,
} from "@nestjs/common"
import { calculateAmountDue, clubWallClock, getStart, isTeamFee } from "@repo/domain/functions"
import {
	type CheckInCash,
	type CheckInEvent,
	type CheckInFee,
	type CheckInFeeState,
	type CheckInGroup,
	type CheckInPlayer,
	type ClubEvent,
	CourseFeeNames,
	type EventCheckIn,
	NotificationTypeChoices,
	RegistrationStatusChoices,
	StartTypeChoices,
} from "@repo/domain/types"
import type { MySql2Database } from "drizzle-orm/mysql2"
import { z } from "zod"

import { AuditService, type AuditContext } from "../../audit"
import { parseBody } from "../../common"
import { toHole } from "../../courses"
import {
	DrizzleService,
	toDbString,
	type PaymentRow,
	type RegistrationFeeRow,
	type RegistrationSlotRow,
} from "../../database"
import { EventsService } from "../../events"
import { StripeService } from "../../stripe/stripe.service"
import { feeAmountFor } from "../fee-amount"
import { InspectorRepository } from "../inspector/inspector.repository"
import { isPaymentIntentId } from "../inspector/stripe-check"
import { EventPlayerRepository } from "../players/event-player.repository"
import { PAY_LATER } from "../players/event-player.service"
import { RegistrationBroadcastService } from "../services/registration-broadcast.service"

import { CheckInRepository } from "./check-in.repository"
import { teamsOf } from "./teams"

/** Marks a payment as cash taken at check-in, which can be undone there. */
export const CHECK_IN_KEY = "check-in"
const CASH = "Cash"
const REQUESTED = "Requested"
/** Unpaid payments the club asked for, rather than ones a player started. */
const ASKED = [REQUESTED, PAY_LATER]
const HELD: string[] = [
	RegistrationStatusChoices.PENDING,
	RegistrationStatusChoices.AWAITING_PAYMENT,
]

/** How far around today an event is listed for starters. */
const DAYS_BEFORE = 2
const DAYS_AFTER = 7

const cashSchema = z.object({
	eventFeeIds: z.array(z.number().int().positive()).min(1, "Choose what they are paying for"),
	amount: z.number().nonnegative(),
})

const COURSE_FEES: string[] = Object.values(CourseFeeNames)

const nameOf = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`

const cents = (dollars: number | string) => Math.round(Number(dollars) * 100)
const addDays = (date: string, days: number) => {
	const d = new Date(`${date}T00:00:00Z`)
	d.setUTCDate(d.getUTCDate() + days)
	return d.toISOString().slice(0, 10)
}

/** Minutes after midnight of a tee time like " 7:45 AM", for ordering. */
export function teeTimeMinutes(teeTime: string): number {
	const m = /(\d+):(\d+)\s*([AP])M/i.exec(teeTime)
	if (!m) return Number.MAX_SAFE_INTEGER
	return (Number(m[1]) % 12) * 60 + Number(m[2]) + (m[3].toUpperCase() === "P" ? 720 : 0)
}

type FeeWithPayment = { fee: RegistrationFeeRow; payment: PaymentRow }
type EventFeeRow = Awaited<ReturnType<InspectorRepository["findEventFees"]>>[number]

/** A required fee check-in collects: course fees are paid in the pro shop. */
const isRequiredHere = ({ fee, feeTypeName }: EventFeeRow) =>
	Boolean(fee.isRequired) && !COURSE_FEES.includes(feeTypeName)

/** Where a player stands on one fee, from the rows on their slot for it. */
export function feeState(
	rows: FeeWithPayment[],
	isRequired: boolean,
	held: boolean,
): CheckInFeeState {
	if (rows.some((r) => r.fee.isPaid)) return "paid"
	// Outside Stripe, a confirmed payment's unpaid fee was waived. In Stripe, it was refunded.
	if (rows.some((r) => r.payment.confirmed && !isPaymentIntentId(r.payment.paymentCode))) {
		return "waived"
	}
	const open = rows.filter((r) => !r.payment.confirmed)
	if (isRequired || (open.length > 0 && held)) return "owed"
	if (open.some((r) => ASKED.includes(r.payment.paymentCode))) return "owed"
	return open.length > 0 ? "started" : "none"
}

/**
 * Check-in: a starter sees each group as it is called to the tee, who still owes a fee, and
 * records the cash they take. Groups and their order come from the imported tee sheet.
 */
@Injectable()
export class CheckInService {
	private readonly logger = new Logger(CheckInService.name)

	constructor(
		@Inject(CheckInRepository) private readonly repository: CheckInRepository,
		@Inject(EventPlayerRepository) private readonly registrations: EventPlayerRepository,
		@Inject(InspectorRepository) private readonly fees: InspectorRepository,
		@Inject(EventsService) private readonly events: EventsService,
		@Inject(StripeService) private readonly stripe: StripeService,
		@Inject(DrizzleService) private readonly drizzle: DrizzleService,
		@Inject(AuditService) private readonly audit: AuditService,
		@Inject(RegistrationBroadcastService) private readonly broadcast: RegistrationBroadcastService,
	) {}

	/** The events around today. */
	async upcoming(now = new Date()): Promise<CheckInEvent[]> {
		const today = clubWallClock(now.toISOString()).date
		return this.repository.eventsBetween(addDays(today, -DAYS_BEFORE), addDays(today, DAYS_AFTER))
	}

	async forEvent(eventId: number, roundId?: number, now = new Date()): Promise<EventCheckIn> {
		const event = await this.events.getEventById(eventId)
		const [slots, feeRows, eventFees, rounds] = await Promise.all([
			this.repository.players(eventId),
			this.repository.fees(eventId),
			this.fees.findEventFees(eventId),
			this.repository.rounds(eventId),
		])
		const sessionFees = await this.repository.sessionFees([
			...new Set(slots.flatMap((s) => s.slot.sessionId ?? [])),
		])

		const today = clubWallClock(now.toISOString()).date
		const shown =
			rounds.find((r) => r.id === roundId) ?? rounds.find((r) => r.roundDate === today) ?? rounds[0]
		const feeName = new Map(eventFees.map((f) => [f.fee.id, f.feeTypeName]))
		const requiredIds = new Set(eventFees.filter(isRequiredHere).map((f) => f.fee.id))
		const teams = await this.teams(event, slots, rounds)

		const bySlot = new Map<number, FeeWithPayment[]>()
		for (const row of feeRows) {
			const slotId = row.fee.registrationSlotId!
			bySlot.set(slotId, [...(bySlot.get(slotId) ?? []), row])
		}

		const toCheckInPlayer = (s: (typeof slots)[number]): CheckInPlayer => {
			const mine = bySlot.get(s.slot.id) ?? []
			const held = HELD.includes(s.slot.status)
			const fees: CheckInFee[] = eventFees.map(({ fee, feeTypeName }) => {
				const rows = mine.filter((r) => r.fee.eventFeeId === fee.id)
				const team = isTeamFee(event, feeTypeName) ? (teams.get(s.slot.id) ?? []) : []
				const teammates = team.filter((m) => m.slot.id !== s.slot.id)
				let state = feeState(rows, Boolean(fee.isRequired), held)
				let paid = rows.find((r) => r.fee.isPaid)
				let paidBy: string | null = null
				if (!paid) {
					for (const mate of teammates) {
						const theirs = (bySlot.get(mate.slot.id) ?? []).filter(
							(r) => r.fee.eventFeeId === fee.id && r.fee.isPaid,
						)
						if (theirs.length === 0) continue
						state = "paid"
						paid = theirs[0]
						paidBy = nameOf(mate.player)
					}
					// Waived for one player of the team, it is waived for the team.
					const teamRows = teammates
						.flatMap((m) => bySlot.get(m.slot.id) ?? [])
						.filter((r) => r.fee.eventFeeId === fee.id)
					if (!paid && feeState(teamRows, false, false) === "waived") state = "waived"
				}
				return {
					eventFeeId: fee.id,
					name: feeTypeName,
					amount: paid
						? Number(paid.fee.amount)
						: feeAmountFor(
								fee,
								s.player,
								sessionFees.find(
									(f) => f.sessionId === s.slot.sessionId && f.eventFeeId === fee.id,
								),
								event.startDate,
							),
					state,
					teammates: teammates.map((m) => nameOf(m.player)),
					paidBy,
				}
			})
			const cash = new Map<number, CheckInCash>()
			for (const { fee, payment } of mine) {
				if (payment.paymentKey !== CHECK_IN_KEY) continue
				const entry = cash.get(payment.id) ?? {
					paymentId: payment.id,
					amount: Number(payment.paymentAmount),
					requiredAmount: 0,
					fees: [],
				}
				if (requiredIds.has(fee.eventFeeId)) entry.requiredAmount += Number(fee.amount)
				entry.fees.push(feeName.get(fee.eventFeeId) ?? "Fee")
				cash.set(payment.id, entry)
			}
			return {
				playerId: s.player.id,
				playerName: nameOf(s.player),
				slotId: s.slot.id,
				// Unpaid, a $0 fee is nothing to collect, and a course fee isn't collected here.
				fees: fees.filter(
					(f) =>
						f.state === "paid" ||
						f.state === "waived" ||
						(f.amount > 0 && !COURSE_FEES.includes(f.name)),
				),
				cash: [...cash.values()],
			}
		}

		const registered = new Map(slots.map((s) => [s.player.id, s]))
		const groups = new Map<string, { group: CheckInGroup; minutes: number; hole: number }>()
		const onTeeSheet = new Set<number>()
		for (const row of shown ? await this.repository.teeSheet(shown.id) : []) {
			onTeeSheet.add(row.playerId)
			const time = row.teeTime.trim()
			const entry = groups.get(row.groupId) ?? {
				group: {
					key: row.groupId,
					start:
						event.startType === StartTypeChoices.SHOTGUN || row.holeNumber !== 1
							? `${time}, hole ${row.holeNumber}`
							: time,
					courseName: row.courseName,
					onTeeSheet: true,
					players: [],
				},
				minutes: teeTimeMinutes(time),
				hole: row.holeNumber,
			}
			const slot = registered.get(row.playerId)
			entry.group.players.push(
				slot
					? toCheckInPlayer(slot)
					: {
							playerId: row.playerId,
							playerName: nameOf(row),
							slotId: null,
							fees: [],
							cash: [],
						},
			)
			groups.set(row.groupId, entry)
		}
		const sorted = [...groups.values()]
			.sort(
				(a, b) =>
					a.minutes - b.minutes ||
					a.hole - b.hole ||
					(a.group.courseName ?? "").localeCompare(b.group.courseName ?? ""),
			)
			.map((entry) => entry.group)

		// Registered players missing from the tee sheet, or everyone when it isn't imported yet.
		const others = new Map<number, CheckInGroup>()
		for (const s of slots) {
			if (onTeeSheet.has(s.player.id)) continue
			const id = s.slot.registrationId!
			const group = others.get(id) ?? {
				key: `registration-${id}`,
				start: this.startOf(event, s),
				courseName: s.courseName,
				onTeeSheet: false,
				players: [],
			}
			group.players.push(toCheckInPlayer(s))
			others.set(id, group)
		}

		return {
			eventId,
			eventName: event.name,
			startDate: event.startDate,
			rounds,
			roundId: shown?.id ?? null,
			groups: [...sorted, ...others.values()],
		}
	}

	/** The players of each slot's team, for an event with teams. */
	private async teams(
		event: ClubEvent,
		slots: Awaited<ReturnType<CheckInRepository["players"]>>,
		rounds: { id: number }[],
	): Promise<Map<number, typeof slots>> {
		const teamSize = event.teamSize ?? 1
		if (teamSize < 2) return new Map()
		// Teams don't change between rounds, so the first tee sheet is enough.
		const groups = new Map<string, number[]>()
		for (const row of rounds[0] ? await this.repository.teeSheet(rounds[0].id) : []) {
			groups.set(row.groupId, [...(groups.get(row.groupId) ?? []), row.playerId])
		}
		const members = slots.map((s) => ({
			slotId: s.slot.id,
			registrationId: s.slot.registrationId!,
			slot: s.slot.slot,
			playerId: s.player.id,
		}))
		const bySlot = new Map(slots.map((s) => [s.slot.id, s]))
		const teams = teamsOf(members, [...groups.values()], teamSize)
		return new Map(
			[...teams].map(([slotId, team]) => [slotId, team.map((m) => bySlot.get(m.slotId)!)]),
		)
	}

	private startOf(
		event: ClubEvent,
		s: Awaited<ReturnType<CheckInRepository["players"]>>[number],
	): string | null {
		try {
			const { holeId, startingOrder } = s.slot
			const start = getStart(event, { holeId, startingOrder }, s.hole ? [toHole(s.hole)] : [])
			return start === "N/A" ? null : start
		} catch {
			return null
		}
	}

	/**
	 * Records cash taken from a player for the fees given: a confirmed Cash payment. An unfinished
	 * online payment for the same player is closed first (its PaymentIntent canceled at Stripe), so
	 * the fees can't be paid twice; anyone else on that payment can still pay theirs. A player held
	 * for payment becomes Reserved, so their cash must cover the required fees they still owe.
	 */
	async recordCash(
		eventId: number,
		slotId: number,
		body: unknown,
		context: AuditContext,
	): Promise<void> {
		const input = parseBody(cashSchema, body)
		const eventFeeIds = [...new Set(input.eventFeeIds)]
		const found = await this.repository.findSlot(slotId)
		if (!found || found.eventId !== eventId) {
			throw new NotFoundException(`Slot ${slotId} not found in event ${eventId}`)
		}
		if (found.playerId === null || found.registrationId === null) {
			throw new ConflictException("That player is no longer registered. Reload the page.")
		}
		const registrationId = found.registrationId
		const event = await this.events.getEventById(eventId)

		const eventFees = await this.fees.findEventFees(eventId)
		const names = new Map(eventFees.map((f) => [f.fee.id, f.feeTypeName]))
		for (const id of eventFeeIds) {
			const name = names.get(id)
			if (name === undefined) {
				throw new BadRequestException(`Event fee ${id} is not a fee of this event`)
			}
			if (COURSE_FEES.includes(name)) {
				throw new BadRequestException(`The ${name} is paid in the pro shop, not at the tee`)
			}
		}
		const teamFeeIds = eventFeeIds.filter((id) => isTeamFee(event, names.get(id)!))
		// A required team fee matters even when it isn't in this cash: a teammate may have paid it.
		const needsTeam = eventFees.some(
			(f) =>
				(eventFeeIds.includes(f.fee.id) || isRequiredHere(f)) && isTeamFee(event, f.feeTypeName),
		)
		const teammates = needsTeam
			? (
					(
						await this.teams(
							event,
							await this.repository.players(eventId),
							await this.repository.rounds(eventId),
						)
					).get(slotId) ?? []
				).filter((m) => m.slot.id !== slotId)
			: []
		const slotIds = [slotId, ...teammates.map((m) => m.slot.id)].sort((a, b) => a - b)

		/**
		 * Unpaid fees this cash replaces: the player's own, and a teammate's team fee. Fees to be
		 * settled later are replaced only when they are the ones paid; the rest are still owed.
		 */
		const isReplaced = (fee: RegistrationFeeRow, p: PaymentRow) =>
			!p.confirmed &&
			(fee.registrationSlotId === slotId && p.paymentCode !== PAY_LATER
				? !COURSE_FEES.includes(names.get(fee.eventFeeId) ?? "")
				: (fee.registrationSlotId === slotId ? eventFeeIds : teamFeeIds).includes(fee.eventFeeId))

		const cash = { event, eventFees, eventFeeIds, amount: input.amount }

		// Stripe is called before the transaction, so no locks are held while it answers. The cash is
		// checked first, so that a refusal leaves the online payment alone.
		const current = (await this.repository.fees(eventId)).filter((r) =>
			slotIds.includes(r.fee.registrationSlotId!),
		)
		await this.checkCash(this.drizzle.db, found, current, cash)
		const closed = new Set<string>()
		for (const { fee, payment: p } of current) {
			if (!isReplaced(fee, p)) continue
			if (!isPaymentIntentId(p.paymentCode) || closed.has(p.paymentCode)) continue
			await this.closeOnlinePayment(p.paymentCode)
			closed.add(p.paymentCode)
		}

		await this.drizzle.db.transaction(async (tx) => {
			const registrationIds = [
				...new Set([registrationId, ...teammates.map((m) => m.slot.registrationId!)]),
			].sort((a, b) => a - b)
			await this.registrations.lockRegistrations(tx, registrationIds)
			const allSlots: RegistrationSlotRow[] = []
			for (const id of registrationIds) {
				allSlots.push(...(await this.registrations.lockSlotsOfRegistration(tx, id)))
			}
			const slots = allSlots.filter((s) => s.registrationId === registrationId)
			const slot = slots.find((s) => s.id === slotId)
			const teamChanged = teammates.some(
				(m) => allSlots.find((s) => s.id === m.slot.id)?.playerId !== m.player.id,
			)
			if (!slot || slot.playerId !== found.playerId || teamChanged) {
				throw new ConflictException("The player's registration changed. Reload the page.")
			}

			const feeRows = await this.registrations.lockFeesOfSlots(tx, slotIds)
			const payments = new Map<number, PaymentRow>()
			for (const id of slotIds) {
				for (const p of await this.fees.findPaymentsOfSlot(tx, id, true)) payments.set(p.id, p)
			}
			const teamRows = feeRows.map((fee) => ({ fee, payment: payments.get(fee.paymentId)! }))
			const rows = teamRows.filter((r) => r.fee.registrationSlotId === slotId)

			const { charges, total, userId, held } = await this.checkCash(tx, slot, teamRows, cash)

			// Take the fees off their unfinished online payments. Anything else on those stays payable.
			for (const p of payments.values()) {
				const replaced = teamRows.filter((r) => r.payment.id === p.id && isReplaced(r.fee, p))
				if (replaced.length === 0) continue
				if (isPaymentIntentId(p.paymentCode) && !closed.has(p.paymentCode)) {
					throw new ConflictException("The player just started paying online. Reload the page.")
				}
				await this.repository.deleteFees(
					tx,
					replaced.map((r) => r.fee.id),
				)
				const left = await this.repository.feesOfPayment(tx, p.id)
				if (left.length === 0) {
					await this.repository.deletePayment(tx, p.id)
					continue
				}
				const due = calculateAmountDue(left.map((f) => Number(f.amount)))
				const leftHeld = allSlots.some(
					(s) => HELD.includes(s.status) && left.some((f) => f.registrationSlotId === s.id),
				)
				await this.repository.updatePayment(tx, p.id, {
					paymentAmount: due.subtotal.toFixed(2),
					transactionFee: p.paymentCode === PAY_LATER ? "0.00" : due.transactionFee.toFixed(2),
					...(isPaymentIntentId(p.paymentCode)
						? { paymentCode: leftHeld ? REQUESTED : "pending", paymentKey: null }
						: {}),
				})
			}
			// A fee refunded earlier is replaced by this one; it stays on its own payment.
			await this.registrations.detachFees(
				tx,
				rows
					.filter(
						(r) => r.payment.confirmed && !r.fee.isPaid && eventFeeIds.includes(r.fee.eventFeeId),
					)
					.map((r) => r.fee.id),
			)

			const now = toDbString(new Date())
			const amount = (total / 100).toFixed(2)
			const paymentId = await this.registrations.insertPayment(tx, {
				paymentCode: CASH,
				paymentKey: CHECK_IN_KEY,
				notificationType: NotificationTypeChoices.ADMIN,
				confirmed: 1,
				eventId,
				userId,
				paymentAmount: amount,
				transactionFee: "0.00",
				paymentDate: now,
				confirmDate: now,
			})
			await this.registrations.insertFees(
				tx,
				charges.map((c) => ({
					isPaid: 1,
					eventFeeId: c.eventFeeId,
					paymentId,
					registrationSlotId: slotId,
					amount: c.amount.toFixed(2),
				})),
			)

			if (held) {
				await this.repository.reserveSlot(tx, slotId)
				const rest = slots.filter((s) => s.id !== slotId && HELD.includes(s.status))
				if (rest.every((s) => s.playerId === null)) {
					const empty = rest.map((s) => s.id)
					if (event.canChoose) await this.registrations.freeSlots(tx, empty)
					else await this.registrations.deleteSlots(tx, empty)
					await this.repository.clearExpiry(tx, registrationId)
				}
			}
			await this.audit.record(tx, context, {
				operation: "check-in.cash.record",
				entityType: "payment",
				entityId: paymentId,
				eventId,
				before: {},
				after: { playerId: found.playerId, eventFeeIds, amount: total / 100 },
			})
		})
		this.broadcast.notifyChange(eventId)
	}

	/**
	 * Refuses cash that can't be recorded, and says what to record. `rows` are the fees on the
	 * player's slot and, for a team fee, their teammates' slots.
	 */
	private async checkCash(
		db: MySql2Database,
		slot: RegistrationSlotRow,
		rows: FeeWithPayment[],
		cash: { event: ClubEvent; eventFees: EventFeeRow[]; eventFeeIds: number[]; amount: number },
	) {
		const { event, eventFees, eventFeeIds, amount } = cash
		const held = HELD.includes(slot.status)
		if (!held && slot.status !== RegistrationStatusChoices.RESERVED) {
			throw new ConflictException("That player is no longer registered. Reload the page.")
		}
		const playerRow = await this.fees.findPlayer(db, slot.playerId!)
		const charges: { eventFeeId: number; amount: number }[] = []
		const owed: string[] = []
		for (const eventFee of eventFees) {
			const { fee, feeTypeName } = eventFee
			const chosen = eventFeeIds.includes(fee.id)
			if (!chosen && !(held && isRequiredHere(eventFee))) continue

			const state = feeState(
				rows.filter((r) => r.fee.eventFeeId === fee.id && r.fee.registrationSlotId === slot.id),
				Boolean(fee.isRequired),
				held,
			)
			const settled = state === "paid" || state === "waived"
			const teamState = isTeamFee(event, feeTypeName)
				? feeState(
						rows.filter((r) => r.fee.eventFeeId === fee.id && r.fee.registrationSlotId !== slot.id),
						false,
						false,
					)
				: "none"
			const teamSettled = teamState === "paid" || teamState === "waived"
			if (chosen && teamSettled && !settled) {
				throw new ConflictException(
					teamState === "paid"
						? "A teammate already paid that for the team, so nothing was recorded. Reload the page."
						: "That is already waived for the team, so nothing was recorded. Reload the page.",
				)
			}
			if (chosen && settled) {
				throw new ConflictException(
					`A fee is already ${state}, so nothing was recorded. Reload the page.`,
				)
			}
			if (settled || teamSettled) continue

			const sessionFee = slot.sessionId
				? await this.fees.findSessionFee(db, slot.sessionId, fee.id)
				: null
			const due = feeAmountFor(fee, playerRow, sessionFee, event.startDate)
			if (chosen) charges.push({ eventFeeId: fee.id, amount: due })
			else if (due > 0) owed.push(`${feeTypeName} ($${due.toFixed(2)})`)
		}
		if (owed.length > 0) {
			throw new ConflictException(
				`They still owe the ${owed.join(" and ")}, which must be paid too. Nothing was recorded.`,
			)
		}
		const total = charges.reduce((sum, c) => sum + cents(c.amount), 0)
		if (total !== cents(amount)) {
			throw new ConflictException(
				`Those fees come to $${(total / 100).toFixed(2)}, not $${amount.toFixed(2)}. Nothing was recorded. Reload the page.`,
			)
		}
		const userId =
			(await this.fees.findRegistrationUserId(db, slot.registrationId!)) ?? playerRow.userId
		if (userId === null) {
			throw new BadRequestException(
				"Neither the registration nor the player has an account to record a payment under. Use the event's cash form.",
			)
		}
		return { charges, total, userId, held }
	}

	/**
	 * Undoes cash recorded at check-in by mistake: the payment and its fees are removed. A player
	 * the cash took off hold stays Reserved, since the online payment it replaced is gone.
	 */
	async undoCash(eventId: number, paymentId: number, context: AuditContext): Promise<void> {
		const slot = await this.repository.slotOfPayment(paymentId)
		await this.drizzle.db.transaction(async (tx) => {
			// Locked in the same order as recordCash, so the two can't deadlock.
			if (slot?.registrationId) {
				await this.registrations.lockRegistrations(tx, [slot.registrationId])
				await this.registrations.lockSlotsOfRegistration(tx, slot.registrationId)
			}
			const feeRows = await this.repository.feesOfPayment(tx, paymentId)
			const row = await this.repository.lockPayment(tx, paymentId)
			if (!row || row.eventId !== eventId || row.paymentKey !== CHECK_IN_KEY) {
				throw new NotFoundException("That cash payment was not found. Reload the page.")
			}
			await this.repository.deleteFees(
				tx,
				feeRows.map((f) => f.id),
			)
			await this.repository.deletePayment(tx, paymentId)
			await this.audit.record(tx, context, {
				operation: "check-in.cash.undo",
				entityType: "payment",
				entityId: paymentId,
				eventId,
				before: {
					amount: Number(row.paymentAmount),
					eventFeeIds: feeRows.map((f) => f.eventFeeId),
					slotId: feeRows[0]?.registrationSlotId ?? null,
				},
				after: { amount: null, eventFeeIds: null, slotId: null },
			})
		})
		this.broadcast.notifyChange(eventId)
	}

	/** Cancels an unfinished PaymentIntent, or refuses when it has been paid. */
	private async closeOnlinePayment(code: string): Promise<void> {
		try {
			const { status } = await this.stripe.retrievePaymentIntent(code)
			if (status === "canceled") return
			if (status !== "succeeded" && status !== "processing") {
				await this.stripe.cancelPaymentIntent(code)
				return
			}
		} catch (error) {
			this.logger.error(`Could not close online payment ${code}`, error)
			throw new BadGatewayException(
				"The player has an unfinished online payment that couldn't be closed. Nothing was recorded. Try again.",
			)
		}
		throw new ConflictException(
			"The player just paid online, so no cash is due. Reload the page in a minute.",
		)
	}
}
