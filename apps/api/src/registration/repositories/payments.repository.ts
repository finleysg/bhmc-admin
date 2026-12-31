import { and, asc, eq, inArray, isNotNull } from "drizzle-orm"
import type { MySql2Database } from "drizzle-orm/mysql2"

import { Inject, Injectable } from "@nestjs/common"

import {
	DrizzleService,
	payment,
	PaymentRowWithDetails,
	refund,
	registrationFee,
	registrationSlot,
	type PaymentInsert,
	type PaymentRow,
	type RefundInsert,
	type RefundRow,
	type RegistrationFeeInsert,
	type RegistrationFeeRow,
} from "../../database"

@Injectable()
export class PaymentsRepository {
	constructor(@Inject(DrizzleService) private drizzle: DrizzleService) {}

	// ==================== PAYMENT ====================

	async findPaymentById(paymentId: number): Promise<PaymentRow | null> {
		const [p] = await this.drizzle.db
			.select()
			.from(payment)
			.where(eq(payment.id, paymentId))
			.limit(1)

		return p ?? null
	}

	async findByPaymentCode(paymentCode: string): Promise<PaymentRow | null> {
		const [p] = await this.drizzle.db
			.select()
			.from(payment)
			.where(eq(payment.paymentCode, paymentCode))
			.limit(1)
		return p ?? null
	}

	async findPaymentsForRegistration(registrationId: number): Promise<PaymentRow[]> {
		return this.drizzle.db
			.selectDistinct({ payment })
			.from(payment)
			.innerJoin(registrationFee, eq(payment.id, registrationFee.paymentId))
			.innerJoin(registrationSlot, eq(registrationFee.registrationSlotId, registrationSlot.id))
			.where(eq(registrationSlot.registrationId, registrationId))
			.then((rows) => rows.map((r) => r.payment))
	}

	/** Payments with a fee for any of these slots. */
	async findPaymentsForSlots(slotIds: number[]): Promise<PaymentRow[]> {
		if (slotIds.length === 0) return []
		return this.drizzle.db
			.selectDistinct({ payment })
			.from(payment)
			.innerJoin(registrationFee, eq(payment.id, registrationFee.paymentId))
			.where(inArray(registrationFee.registrationSlotId, slotIds))
			.then((rows) => rows.map((r) => r.payment))
	}

	async findPaymentWithDetailsById(paymentId: number): Promise<PaymentRowWithDetails | null> {
		const results = await this.drizzle.db
			.select({
				payment,
				details: registrationFee,
			})
			.from(payment)
			.leftJoin(registrationFee, eq(payment.id, registrationFee.paymentId))
			.where(eq(payment.id, paymentId))

		if (!results[0]?.payment) return null

		return {
			...results[0].payment,
			paymentDetails: results.filter((r) => r.details !== null).map((r) => r.details!) ?? [],
		}
	}

	async createPayment(data: PaymentInsert): Promise<number> {
		const [result] = await this.drizzle.db.insert(payment).values(data)
		return Number(result.insertId)
	}

	async updatePayment(paymentId: number, data: Partial<PaymentInsert>): Promise<void> {
		await this.drizzle.db.update(payment).set(data).where(eq(payment.id, paymentId))
	}

	/**
	 * Saves a new intent on its payment. False, saving nothing, when the payment is gone, was paid,
	 * or no longer has the code it replaces (its players were dropped, or another window started
	 * paying, say).
	 */
	async updatePaymentIntent(
		paymentId: number,
		replacedCode: string,
		paymentCode: string,
		paymentKey: string,
	): Promise<boolean> {
		const [result] = await this.drizzle.db
			.update(payment)
			.set({ paymentCode, paymentKey })
			.where(
				and(
					eq(payment.id, paymentId),
					eq(payment.paymentCode, replacedCode),
					eq(payment.confirmed, 0),
				),
			)
		return result.affectedRows > 0
	}

	// TODO: turn this into a soft delete
	async deletePayment(paymentId: number): Promise<void> {
		await this.drizzle.db.delete(payment).where(eq(payment.id, paymentId))
	}

	// ==================== PAYMENT DETAIL ====================

	async findPaymentDetailsByPayment(paymentId: number): Promise<RegistrationFeeRow[]> {
		return this.drizzle.db
			.select()
			.from(registrationFee)
			.where(eq(registrationFee.paymentId, paymentId))
	}

	async createPaymentDetail(data: RegistrationFeeInsert): Promise<number> {
		const [result] = await this.drizzle.db.insert(registrationFee).values(data)
		return Number(result.insertId)
	}

	async updatePaymentDetailStatus(
		feeIds: number[],
		isPaid: boolean,
		tx?: MySql2Database,
	): Promise<void> {
		if (feeIds.length === 0) return
		await (tx ?? this.drizzle.db)
			.update(registrationFee)
			.set({ isPaid: isPaid ? 1 : 0 })
			.where(inArray(registrationFee.id, feeIds))
	}

	async findPaidFeesBySlotIds(slotIds: number[]): Promise<{ id: number; paymentId: number }[]> {
		if (slotIds.length === 0) return []
		const rows = await this.drizzle.db
			.select({ id: registrationFee.id, paymentId: registrationFee.paymentId })
			.from(registrationFee)
			.where(
				and(
					inArray(registrationFee.registrationSlotId, slotIds),
					eq(registrationFee.isPaid, 1),
					isNotNull(registrationFee.paymentId),
				),
			)
		return rows.map((r) => ({ id: r.id, paymentId: r.paymentId }))
	}

	/** A locking read of fees, each with its payment's code (in id order, so locks are taken in one order). */
	async lockFeesWithPaymentCode(tx: MySql2Database, feeIds: number[]) {
		if (feeIds.length === 0) return []
		return tx
			.select({ fee: registrationFee, paymentCode: payment.paymentCode })
			.from(registrationFee)
			.innerJoin(payment, eq(registrationFee.paymentId, payment.id))
			.where(inArray(registrationFee.id, feeIds))
			.orderBy(asc(registrationFee.id))
			.for("update")
	}

	async deletePaymentDetailsByPayment(paymentId: number): Promise<void> {
		await this.drizzle.db.delete(registrationFee).where(eq(registrationFee.paymentId, paymentId))
	}

	// ==================== REFUND ====================

	async findRefundByRefundCode(refundCode: string): Promise<RefundRow | null> {
		const [r] = await this.drizzle.db
			.select()
			.from(refund)
			.where(eq(refund.refundCode, refundCode))
			.limit(1)
		return r ?? null
	}

	async createRefund(data: RefundInsert, tx?: MySql2Database): Promise<number> {
		const [result] = await (tx ?? this.drizzle.db).insert(refund).values(data)
		return Number(result.insertId)
	}

	async deleteRefund(refundId: number, tx?: MySql2Database): Promise<void> {
		await (tx ?? this.drizzle.db).delete(refund).where(eq(refund.id, refundId))
	}

	async findRefundById(refundId: number): Promise<RefundRow | null> {
		const [r] = await this.drizzle.db.select().from(refund).where(eq(refund.id, refundId)).limit(1)
		return r ?? null
	}

	async updateRefundCode(refundId: number, refundCode: string): Promise<void> {
		await this.drizzle.db.update(refund).set({ refundCode }).where(eq(refund.id, refundId))
	}

	async confirmRefund(refundId: number): Promise<void> {
		await this.drizzle.db.update(refund).set({ confirmed: 1 }).where(eq(refund.id, refundId))
	}
}
