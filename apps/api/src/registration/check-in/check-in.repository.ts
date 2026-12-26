import { and, asc, eq, gte, inArray, isNotNull, lte, ne } from "drizzle-orm"
import type { MySql2Database } from "drizzle-orm/mysql2"

import { Inject, Injectable } from "@nestjs/common"
import {
	EventStatusChoices,
	EventTypeChoices,
	RegistrationStatusChoices,
	RegistrationTypeChoices,
} from "@repo/domain/types"

import {
	course,
	DrizzleService,
	event,
	eventPairing,
	eventSessionFee,
	hole,
	payment,
	player,
	registration,
	registrationFee,
	registrationSlot,
	round,
	type PaymentInsert,
} from "../../database"

const { RESERVED, PENDING, AWAITING_PAYMENT } = RegistrationStatusChoices

/** Reads and writes for check-in; locks come from EventPlayerRepository, in its order. */
@Injectable()
export class CheckInRepository {
	constructor(@Inject(DrizzleService) private readonly drizzle: DrizzleService) {}

	private get db() {
		return this.drizzle.db
	}

	/** Events players sign up and play, starting in a range of dates (YYYY-MM-DD). */
	async eventsBetween(from: string, to: string) {
		return this.db
			.select({ eventId: event.id, eventName: event.name, startDate: event.startDate })
			.from(event)
			.where(
				and(
					gte(event.startDate, from),
					lte(event.startDate, to),
					ne(event.registrationType, RegistrationTypeChoices.NONE),
					ne(event.status, EventStatusChoices.CANCELED),
					inArray(event.eventType, [
						EventTypeChoices.WEEKNIGHT,
						EventTypeChoices.WEEKEND_MAJOR,
						EventTypeChoices.OPEN,
						EventTypeChoices.OTHER,
					]),
				),
			)
			.orderBy(asc(event.startDate), asc(event.id))
	}

	/** The event's players: registered, or held for payment. */
	async players(eventId: number) {
		return this.db
			.select({ slot: registrationSlot, player, hole, courseName: course.name })
			.from(registrationSlot)
			.innerJoin(player, eq(registrationSlot.playerId, player.id))
			.innerJoin(registration, eq(registrationSlot.registrationId, registration.id))
			.leftJoin(course, eq(registration.courseId, course.id))
			.leftJoin(hole, eq(registrationSlot.holeId, hole.id))
			.where(
				and(
					eq(registrationSlot.eventId, eventId),
					inArray(registrationSlot.status, [RESERVED, PENDING, AWAITING_PAYMENT]),
				),
			)
			.orderBy(asc(registrationSlot.startingOrder), asc(registrationSlot.slot))
	}

	/** The fees on the event's slots, each with its payment. */
	async fees(eventId: number) {
		return this.db
			.select({ fee: registrationFee, payment })
			.from(registrationFee)
			.innerJoin(payment, eq(registrationFee.paymentId, payment.id))
			.innerJoin(registrationSlot, eq(registrationFee.registrationSlotId, registrationSlot.id))
			.where(eq(registrationSlot.eventId, eventId))
			.orderBy(asc(registrationFee.id))
	}

	async sessionFees(sessionIds: number[]) {
		if (sessionIds.length === 0) return []
		return this.db
			.select()
			.from(eventSessionFee)
			.where(inArray(eventSessionFee.sessionId, sessionIds))
	}

	/** The rounds with an imported tee sheet. */
	async rounds(eventId: number) {
		return this.db
			.selectDistinct({
				id: round.id,
				roundNumber: round.roundNumber,
				roundDate: round.roundDate,
			})
			.from(round)
			.innerJoin(eventPairing, eq(eventPairing.roundId, round.id))
			.where(eq(round.eventId, eventId))
			.orderBy(asc(round.roundNumber))
	}

	/** A round's tee sheet, as imported from Golf Genius. */
	async teeSheet(roundId: number) {
		return this.db
			.select({
				groupId: eventPairing.pairingGroupId,
				teeTime: eventPairing.teeTime,
				playerId: eventPairing.playerId,
				firstName: player.firstName,
				lastName: player.lastName,
				holeNumber: hole.holeNumber,
				courseName: course.name,
			})
			.from(eventPairing)
			.innerJoin(player, eq(eventPairing.playerId, player.id))
			.innerJoin(hole, eq(eventPairing.holeId, hole.id))
			.innerJoin(course, eq(eventPairing.courseId, course.id))
			.where(eq(eventPairing.roundId, roundId))
			.orderBy(asc(eventPairing.id))
	}

	async findSlot(slotId: number) {
		const [row] = await this.db
			.select()
			.from(registrationSlot)
			.where(eq(registrationSlot.id, slotId))
			.limit(1)
		return row ?? null
	}

	/** The slot of the player a check-in cash payment is for. */
	async slotOfPayment(paymentId: number) {
		const [row] = await this.db
			.select({ slot: registrationSlot })
			.from(registrationFee)
			.innerJoin(registrationSlot, eq(registrationFee.registrationSlotId, registrationSlot.id))
			.where(eq(registrationFee.paymentId, paymentId))
			.limit(1)
		return row?.slot ?? null
	}

	async deleteFees(tx: MySql2Database, feeIds: number[]): Promise<void> {
		if (feeIds.length === 0) return
		await tx.delete(registrationFee).where(inArray(registrationFee.id, feeIds))
	}

	async feesOfPayment(tx: MySql2Database, paymentId: number) {
		return tx
			.select()
			.from(registrationFee)
			.where(eq(registrationFee.paymentId, paymentId))
			.for("update")
	}

	async lockPayment(tx: MySql2Database, paymentId: number) {
		const [row] = await tx
			.select()
			.from(payment)
			.where(eq(payment.id, paymentId))
			.limit(1)
			.for("update")
		return row ?? null
	}

	async updatePayment(
		tx: MySql2Database,
		paymentId: number,
		values: Partial<PaymentInsert>,
	): Promise<void> {
		await tx.update(payment).set(values).where(eq(payment.id, paymentId))
	}

	async deletePayment(tx: MySql2Database, paymentId: number): Promise<void> {
		await tx.delete(payment).where(eq(payment.id, paymentId))
	}

	/** Reserves a held slot for its player. */
	async reserveSlot(tx: MySql2Database, slotId: number): Promise<void> {
		await tx
			.update(registrationSlot)
			.set({ status: RESERVED })
			.where(and(eq(registrationSlot.id, slotId), isNotNull(registrationSlot.playerId)))
	}

	/** Ends the hold on a registration, so expiry cleanup leaves it alone. */
	async clearExpiry(tx: MySql2Database, registrationId: number): Promise<void> {
		await tx.update(registration).set({ expires: null }).where(eq(registration.id, registrationId))
	}
}
