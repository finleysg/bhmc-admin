import {
	BadGatewayException,
	BadRequestException,
	Inject,
	Injectable,
	Logger,
} from "@nestjs/common"

import { Refund, RefundRequest } from "@repo/domain/types"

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
			try {
				const code = await this.stripeService.createRefund(
					r.paymentCode,
					r.amount,
					`refund-${r.refundId}`,
				)
				await this.paymentsRepository.updateRefundCode(r.refundId, code)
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

	/**
	 * Refunds the given fees of each payment (all the payment's fees when none are given). Refuses,
	 * before refunding anything, a fee that is not on the payment named with it, and refuses when
	 * nothing is refundable: no fee is paid through Stripe.
	 */
	async processRefunds(requests: RefundRequest[], issuerId: number): Promise<void> {
		if (!requests.length) {
			throw new BadRequestException("At least one refund request is required")
		}
		const feeIds: number[] = []
		for (const request of requests) {
			const fees = await this.paymentsRepository.findPaymentDetailsByPayment(request.paymentId)
			const onPayment = new Set(fees.map((f) => f.id))
			const stray = request.registrationFeeIds.filter((id) => !onPayment.has(id))
			if (stray.length > 0) {
				throw new BadRequestException(
					`Fee ${stray.join(", ")} is not on payment ${request.paymentId}`,
				)
			}
			feeIds.push(
				...(request.registrationFeeIds.length > 0 ? request.registrationFeeIds : onPayment),
			)
		}
		const issued = await this.refundFees(feeIds, issuerId)
		if (issued.length === 0) {
			throw new BadRequestException("Nothing to refund: no fee is paid through Stripe")
		}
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

	/** Confirm refund after Stripe webhook. */
	async confirmRefund(refundCode: string): Promise<void> {
		const row = await this.paymentsRepository.findRefundByRefundCode(refundCode)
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
