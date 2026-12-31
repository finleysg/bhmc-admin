import { and, asc, count, eq, inArray, like, max, or, sql, sum, type SQL } from "drizzle-orm"
import type { MySql2Database } from "drizzle-orm/mysql2"

import { Inject, Injectable } from "@nestjs/common"
import { EventTypeChoices, RegistrationStatusChoices } from "@repo/domain/types"

import { containing, type Paging } from "../../common"
import {
	course,
	DrizzleService,
	event,
	eventFee,
	feeType,
	hole,
	payment,
	player,
	registration,
	registrationFee,
	registrationSlot,
	type PaymentInsert,
	type RegistrationFeeInsert,
	type RegistrationInsert,
	type RegistrationSlotInsert,
} from "../../database"

/** The affected row count of an UPDATE. */
const affected = (result: unknown) => (result as [{ affectedRows: number }])[0].affectedRows

/**
 * Data access for event player management. Locks are always taken in one order (registrations,
 * then slots, then fees, each by ascending id) so concurrent operations can't deadlock.
 */
@Injectable()
export class EventPlayerRepository {
	constructor(@Inject(DrizzleService) private readonly drizzle: DrizzleService) {}

	private get db() {
		return this.drizzle.db
	}

	// ==================== READS ====================

	/** One page of the event's players (Reserved slots with a player), by last then first name. */
	async listPlayers(eventId: number, q: string | undefined, paging: Paging) {
		const where: SQL[] = [
			eq(registrationSlot.eventId, eventId),
			eq(registrationSlot.status, RegistrationStatusChoices.RESERVED),
		]
		if (q) {
			const pattern = containing(q)
			where.push(
				or(
					like(player.lastName, pattern),
					like(player.firstName, pattern),
					like(player.email, pattern),
					like(player.ghin, pattern),
					like(sql`CONCAT(${player.firstName}, ' ', ${player.lastName})`, pattern),
				)!,
			)
		}
		const rows = await this.db
			.select({
				slot: registrationSlot,
				firstName: player.firstName,
				lastName: player.lastName,
				ghin: player.ghin,
				signedUpBy: registration.signedUpBy,
				courseName: course.name,
				hole,
			})
			.from(registrationSlot)
			.innerJoin(player, eq(registrationSlot.playerId, player.id))
			.innerJoin(registration, eq(registrationSlot.registrationId, registration.id))
			.leftJoin(course, eq(registration.courseId, course.id))
			.leftJoin(hole, eq(registrationSlot.holeId, hole.id))
			.where(and(...where))
			.orderBy(asc(player.lastName), asc(player.firstName), asc(registrationSlot.id))
			.limit(paging.pageSize)
			.offset(paging.offset)
		const [counted] = await this.db
			.select({ n: count() })
			.from(registrationSlot)
			.innerJoin(player, eq(registrationSlot.playerId, player.id))
			.innerJoin(registration, eq(registrationSlot.registrationId, registration.id))
			.where(and(...where))
		return { rows, total: counted?.n ?? 0 }
	}

	/** The total of each slot's paid fees. */
	async findPaidTotals(slotIds: number[]) {
		if (slotIds.length === 0) return []
		return this.db
			.select({ slotId: registrationFee.registrationSlotId, paid: sum(registrationFee.amount) })
			.from(registrationFee)
			.where(
				and(inArray(registrationFee.registrationSlotId, slotIds), eq(registrationFee.isPaid, 1)),
			)
			.groupBy(registrationFee.registrationSlotId)
	}

	async findRegistration(registrationId: number) {
		const [row] = await this.db
			.select({ registration, courseName: course.name })
			.from(registration)
			.leftJoin(course, eq(registration.courseId, course.id))
			.where(eq(registration.id, registrationId))
			.limit(1)
		return row ?? null
	}

	/** The registration's slots, by slot order, with player names and holes. */
	async findGroupSlots(registrationId: number) {
		return this.db
			.select({
				slot: registrationSlot,
				firstName: player.firstName,
				lastName: player.lastName,
				email: player.email,
				hole,
			})
			.from(registrationSlot)
			.leftJoin(player, eq(registrationSlot.playerId, player.id))
			.leftJoin(hole, eq(registrationSlot.holeId, hole.id))
			.where(eq(registrationSlot.registrationId, registrationId))
			.orderBy(asc(registrationSlot.slot), asc(registrationSlot.id))
	}

	/** The fees on the slots, with their fee type and their payment's code. */
	async findFeesOfSlots(slotIds: number[]) {
		if (slotIds.length === 0) return []
		return this.db
			.select({ fee: registrationFee, feeTypeName: feeType.name, paymentCode: payment.paymentCode })
			.from(registrationFee)
			.innerJoin(eventFee, eq(registrationFee.eventFeeId, eventFee.id))
			.innerJoin(feeType, eq(eventFee.feeTypeId, feeType.id))
			.innerJoin(payment, eq(registrationFee.paymentId, payment.id))
			.where(inArray(registrationFee.registrationSlotId, slotIds))
			.orderBy(asc(registrationFee.id))
	}

	async findSlots(slotIds: number[]) {
		if (slotIds.length === 0) return []
		return this.db.select().from(registrationSlot).where(inArray(registrationSlot.id, slotIds))
	}

	/** The ids of every slot at a start (any status). */
	async findSlotIdsAtStart(eventId: number, holeId: number, startingOrder: number) {
		const rows = await this.db
			.select({ id: registrationSlot.id })
			.from(registrationSlot)
			.where(
				and(
					eq(registrationSlot.eventId, eventId),
					eq(registrationSlot.holeId, holeId),
					eq(registrationSlot.startingOrder, startingOrder),
				),
			)
		return rows.map((r) => r.id)
	}

	async findHole(holeId: number) {
		const [row] = await this.db.select().from(hole).where(eq(hole.id, holeId)).limit(1)
		return row ?? null
	}

	async findPlayers(playerIds: number[]) {
		if (playerIds.length === 0) return []
		return this.db.select().from(player).where(inArray(player.id, playerIds))
	}

	// ==================== LOCKS ====================

	async lockRegistrations(tx: MySql2Database, registrationIds: number[]) {
		if (registrationIds.length === 0) return []
		return tx
			.select()
			.from(registration)
			.where(inArray(registration.id, registrationIds))
			.orderBy(asc(registration.id))
			.for("update")
	}

	async lockSlots(tx: MySql2Database, slotIds: number[]) {
		if (slotIds.length === 0) return []
		return tx
			.select()
			.from(registrationSlot)
			.where(inArray(registrationSlot.id, slotIds))
			.orderBy(asc(registrationSlot.id))
			.for("update")
	}

	async lockSlotsOfRegistration(tx: MySql2Database, registrationId: number) {
		return tx
			.select()
			.from(registrationSlot)
			.where(eq(registrationSlot.registrationId, registrationId))
			.orderBy(asc(registrationSlot.id))
			.for("update")
	}

	async lockFeesOfSlots(tx: MySql2Database, slotIds: number[]) {
		if (slotIds.length === 0) return []
		return tx
			.select()
			.from(registrationFee)
			.where(inArray(registrationFee.registrationSlotId, slotIds))
			.orderBy(asc(registrationFee.id))
			.for("update")
	}

	/** The player's slot in the event, if any (locked through the event-and-player unique key). */
	async lockPlayerSlot(tx: MySql2Database, eventId: number, playerId: number) {
		const [row] = await tx
			.select()
			.from(registrationSlot)
			.where(and(eq(registrationSlot.eventId, eventId), eq(registrationSlot.playerId, playerId)))
			.limit(1)
			.for("update")
		return row ?? null
	}

	// ==================== WRITES ====================

	async detachFees(tx: MySql2Database, feeIds: number[]): Promise<void> {
		if (feeIds.length === 0) return
		await tx
			.update(registrationFee)
			.set({ registrationSlotId: null })
			.where(inArray(registrationFee.id, feeIds))
	}

	async setFeesSlot(tx: MySql2Database, feeIds: number[], slotId: number): Promise<void> {
		if (feeIds.length === 0) return
		await tx
			.update(registrationFee)
			.set({ registrationSlotId: slotId })
			.where(inArray(registrationFee.id, feeIds))
	}

	/** Frees slots: no player, no registration, Available. */
	async freeSlots(tx: MySql2Database, slotIds: number[]): Promise<void> {
		if (slotIds.length === 0) return
		await tx
			.update(registrationSlot)
			.set({ playerId: null, registrationId: null, status: RegistrationStatusChoices.AVAILABLE })
			.where(inArray(registrationSlot.id, slotIds))
	}

	async deleteSlots(tx: MySql2Database, slotIds: number[]): Promise<void> {
		if (slotIds.length === 0) return
		await tx.delete(registrationSlot).where(inArray(registrationSlot.id, slotIds))
	}

	async setSlotPlayer(tx: MySql2Database, slotId: number, playerId: number | null): Promise<void> {
		await tx.update(registrationSlot).set({ playerId }).where(eq(registrationSlot.id, slotId))
	}

	/**
	 * Gives an Available slot to a player (Reserved, unless another status is given). Returns false
	 * if the slot is no longer Available.
	 */
	async claimSlot(
		tx: MySql2Database,
		slotId: number,
		playerId: number,
		registrationId: number,
		status: string = RegistrationStatusChoices.RESERVED,
	): Promise<boolean> {
		const result = await tx
			.update(registrationSlot)
			.set({ playerId, registrationId, status })
			.where(
				and(
					eq(registrationSlot.id, slotId),
					eq(registrationSlot.status, RegistrationStatusChoices.AVAILABLE),
				),
			)
		return affected(result) === 1
	}

	async insertRegistration(tx: MySql2Database, values: RegistrationInsert): Promise<number> {
		const [result] = await tx.insert(registration).values(values)
		return Number(result.insertId)
	}

	async insertSlot(tx: MySql2Database, values: RegistrationSlotInsert): Promise<number> {
		const [result] = await tx.insert(registrationSlot).values(values)
		return Number(result.insertId)
	}

	async insertPayment(tx: MySql2Database, values: PaymentInsert): Promise<number> {
		const [result] = await tx.insert(payment).values(values)
		return Number(result.insertId)
	}

	async insertFees(tx: MySql2Database, values: RegistrationFeeInsert[]): Promise<void> {
		if (values.length === 0) return
		await tx.insert(registrationFee).values(values)
	}

	/** Makes players club members for a season (a season registration). */
	async markMembers(tx: MySql2Database, playerIds: number[], season: number): Promise<void> {
		if (playerIds.length === 0) return
		await tx
			.update(player)
			.set({ isMember: 1, lastSeason: season })
			.where(inArray(player.id, playerIds))
	}

	/**
	 * Takes club membership away (a dropped season registration, whose slots are already freed). The
	 * last season goes back to that of the player's latest remaining season registration, if any.
	 */
	async clearMembership(tx: MySql2Database, playerIds: number[]): Promise<void> {
		if (playerIds.length === 0) return
		const lastSeason = tx
			.select({ season: max(event.season) })
			.from(registrationSlot)
			.innerJoin(event, eq(registrationSlot.eventId, event.id))
			.where(
				and(
					eq(registrationSlot.playerId, player.id),
					eq(registrationSlot.status, RegistrationStatusChoices.RESERVED),
					eq(event.eventType, EventTypeChoices.SEASON_REGISTRATION),
				),
			)
		await tx
			.update(player)
			.set({ isMember: 0, lastSeason: sql`(${lastSeason})` })
			.where(inArray(player.id, playerIds))
	}

	/** Makes someone else the registering user, and the one an open payment is asked of. */
	async changePayer(
		tx: MySql2Database,
		registrationId: number,
		paymentId: number,
		userId: number,
	): Promise<void> {
		await tx.update(registration).set({ userId }).where(eq(registration.id, registrationId))
		await tx.update(payment).set({ userId }).where(eq(payment.id, paymentId))
	}

	async setExpiry(tx: MySql2Database, registrationId: number, expires: string): Promise<void> {
		await tx.update(registration).set({ expires }).where(eq(registration.id, registrationId))
	}

	async updateNotes(tx: MySql2Database, registrationId: number, notes: string | null) {
		await tx.update(registration).set({ notes }).where(eq(registration.id, registrationId))
	}
}
