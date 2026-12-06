import {
	BadGatewayException,
	BadRequestException,
	Inject,
	Injectable,
	Logger,
} from "@nestjs/common"

import type { Refund } from "@repo/domain/types"

import { DrizzleService, toDbString, type RegistrationFeeRow } from "../../database"
import { isStripeRefusal, StripeService } from "../../stripe/stripe.service"
import { isPaymentIntentId } from "../inspector/stripe-check"
import { PaymentsRepository } from "../repositories/payments.repository"
import { toRefund } from "../mappers"

/** A refund made at Stripe: the payment, the amount (dollars), and the fees it covers. */
export interface IssuedRefund {
	refundId: number
	paymentId: number
	amount: number
	feeIds: number[]
}

/** The metadata key on a Stripe refund that names the refund it records here. */
export const REFUND_ID_METADATA = "refundId"

interface PendingRefund extends IssuedRefund {
	paymentCode: string
}

@Injectable()
export class RefundService {
	private readonly logger = new Logger(RefundService.name)

	constructor(
		@Inject(DrizzleService) private readonly drizzle: DrizzleService,
		@Inject(PaymentsRepository) private readonly paymentsRepository: PaymentsRepository,
		@Inject(StripeService) private readonly stripeService: StripeService,
	) {}

	/**
	 * Refunds fees through Stripe, one refund per payment. Fees that are not paid, or were not
	 * paid through Stripe, are skipped. Returns the refunds issued.
	 *
	 * Each refund is recorded before Stripe is asked for it, in a transaction that locks the fees:
	 * a pending refund, and the fees marked unpaid. A second refund of the same fee waits for the
	 * lock, then finds the fee unpaid, so it can't go out twice. Stripe is called after commit with
	 * the refund's id as its idempotency key. If Stripe refuses, the record is undone; if the
	 * outcome is unknown (a network error, say), the refund stays pending for review.
	 */
	async refundFees(feeIds: number[], issuerId: number): Promise<IssuedRefund[]> {
		const pending = await this.drizzle.db.transaction(async (tx) => {
			const rows = await this.paymentsRepository.lockFeesWithPaymentCode(tx, feeIds)
			const byPayment = new Map<number, { paymentCode: string; fees: RegistrationFeeRow[] }>()
			for (const { fee, paymentCode } of rows) {
				if (!fee.isPaid || !isPaymentIntentId(paymentCode)) continue
				const group = byPayment.get(fee.paymentId) ?? { paymentCode, fees: [] }
				group.fees.push(fee)
				byPayment.set(fee.paymentId, group)
			}

			const recorded: PendingRefund[] = []
			for (const [paymentId, { paymentCode, fees }] of byPayment) {
				const cents = fees.reduce((sum, f) => sum + Math.round(parseFloat(f.amount) * 100), 0)
				if (cents <= 0) continue
				const amount = cents / 100
				const refundId = await this.paymentsRepository.createRefund(
					{
						refundCode: `pending-${Math.random().toString(36).substring(2, 8)}`,
						refundAmount: amount.toFixed(2),
						confirmed: 0,
						refundDate: toDbString(new Date()),
						issuerId,
						paymentId,
					},
					tx,
				)
				const ids = fees.map((f) => f.id)
				await this.paymentsRepository.updatePaymentDetailStatus(ids, false, tx)
				recorded.push({ refundId, paymentId, paymentCode, amount, feeIds: ids })
			}
			return recorded
		})

		const issued: IssuedRefund[] = []
		for (const [i, r] of pending.entries()) {
			let code: string
			try {
				code = await this.stripeService.createRefund(
					r.paymentCode,
					r.amount,
					`refund-${r.refundId}`,
					{ [REFUND_ID_METADATA]: String(r.refundId) },
				)
			} catch (error) {
				// Refunds after this one were never sent, so they are undone with it.
				const refused = isStripeRefusal(error)
				await this.undo(refused ? pending.slice(i) : pending.slice(i + 1))
				const message = error instanceof Error ? error.message : String(error)
				if (refused) {
					this.logger.warn(`Stripe refused the refund of payment ${r.paymentId}: ${message}`)
					throw new BadRequestException(
						`Stripe refused the refund of payment ${r.paymentId}: ${message}`,
					)
				}
				this.logger.error(
					`Stripe refund failed for payment ${r.paymentId}. ` +
						`Refund record ${r.refundId} remains in pending state for manual review.`,
					error,
				)
				throw new BadGatewayException(
					`Stripe did not confirm the refund of payment ${r.paymentId}. It is recorded as pending for review.`,
				)
			}
			// The refund is made. If saving its code fails, its webhooks (which carry our refund's id)
			// save it instead, so this doesn't fail the change.
			try {
				await this.paymentsRepository.updateRefundCode(r.refundId, code)
			} catch (error) {
				this.logger.error(
					`Refund ${r.refundId} was made at Stripe (${code}) but its code wasn't saved; its webhook will save it.`,
					error,
				)
			}
			issued.push({
				refundId: r.refundId,
				paymentId: r.paymentId,
				amount: r.amount,
				feeIds: r.feeIds,
			})
		}
		return issued
	}

	/** Undoes refunds recorded but not made at Stripe: the fees are paid again and the refund removed. */
	private async undo(refunds: PendingRefund[]): Promise<void> {
		if (refunds.length === 0) return
		await this.drizzle.db.transaction(async (tx) => {
			for (const r of refunds) {
				await this.paymentsRepository.updatePaymentDetailStatus(r.feeIds, true, tx)
				await this.paymentsRepository.deleteRefund(r.refundId, tx)
			}
		})
	}

	/** Create refund record. */
	async createRefund(data: {
		refundCode: string
		refundAmount: number
		notes: string
		issuerId: number
		paymentId: number
	}): Promise<number> {
		return this.paymentsRepository.createRefund({
			refundCode: data.refundCode,
			refundAmount: data.refundAmount.toFixed(2),
			notes: data.notes,
			confirmed: 0,
			refundDate: toDbString(new Date()),
			issuerId: data.issuerId,
			paymentId: data.paymentId,
		})
	}

	/** Find refund by Stripe refund code. */
	async findRefundByRefundCode(refundCode: string): Promise<Refund | null> {
		const row = await this.paymentsRepository.findRefundByRefundCode(refundCode)
		return row ? toRefund(row) : null
	}

	/**
	 * Whether a refund Stripe tells us about is one we made: its metadata names our refund. If so,
	 * its Stripe code is saved on our refund (refundFees may not have saved it yet).
	 */
	async recordOwnRefund(
		refundCode: string,
		metadata: Record<string, string> | null,
	): Promise<boolean> {
		const id = Number(metadata?.[REFUND_ID_METADATA])
		const row =
			Number.isInteger(id) && id > 0 ? await this.paymentsRepository.findRefundById(id) : null
		if (!row) return false
		if (row.refundCode !== refundCode) {
			await this.paymentsRepository.updateRefundCode(row.id, refundCode)
		}
		return true
	}

	/**
	 * Confirms a refund after Stripe's webhook, found by its Stripe code or, for one we made whose
	 * code isn't saved yet, by the refund id in its metadata.
	 */
	async confirmRefund(
		refundCode: string,
		metadata: Record<string, string> | null = null,
	): Promise<void> {
		let row = await this.paymentsRepository.findRefundByRefundCode(refundCode)
		if (!row && (await this.recordOwnRefund(refundCode, metadata))) {
			row = await this.paymentsRepository.findRefundByRefundCode(refundCode)
		}
		if (!row) {
			this.logger.warn(`Refund ${refundCode} not found for confirmation`)
			return
		}
		if (row.confirmed) {
			this.logger.log(`Refund ${refundCode} already confirmed`)
			return
		}
		await this.paymentsRepository.confirmRefund(row.id)
	}
}
