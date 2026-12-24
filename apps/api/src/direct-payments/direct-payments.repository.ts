import { and, desc, eq, isNull } from "drizzle-orm"
import { alias } from "drizzle-orm/mysql-core"
import type { MySql2Database } from "drizzle-orm/mysql2"

import { Inject, Injectable } from "@nestjs/common"

import { authUser, directPayment, DrizzleService, type DirectPaymentInsert } from "../database"

const recorder = alias(authUser, "recorder")
const voider = alias(authUser, "voider")

@Injectable()
export class DirectPaymentsRepository {
	constructor(@Inject(DrizzleService) private readonly drizzle: DrizzleService) {}

	/** The event's entries, newest first; `counted` leaves out voided ones. */
	async entries(eventId: number, counted = false) {
		return this.drizzle.db
			.select({
				entry: directPayment,
				recorderFirst: recorder.firstName,
				recorderLast: recorder.lastName,
				voiderFirst: voider.firstName,
				voiderLast: voider.lastName,
			})
			.from(directPayment)
			.innerJoin(recorder, eq(directPayment.recordedById, recorder.id))
			.leftJoin(voider, eq(directPayment.voidedById, voider.id))
			.where(
				and(
					eq(directPayment.eventId, eventId),
					counted ? isNull(directPayment.voidedAt) : undefined,
				),
			)
			.orderBy(desc(directPayment.id))
	}

	async lock(tx: MySql2Database, entryId: number) {
		const [row] = await tx
			.select()
			.from(directPayment)
			.where(eq(directPayment.id, entryId))
			.for("update")
		return row ?? null
	}

	async insert(tx: MySql2Database, values: DirectPaymentInsert): Promise<number> {
		const [result] = await tx.insert(directPayment).values(values)
		return Number(result.insertId)
	}

	async update(
		tx: MySql2Database,
		entryId: number,
		values: Partial<DirectPaymentInsert>,
	): Promise<void> {
		await tx.update(directPayment).set(values).where(eq(directPayment.id, entryId))
	}
}
