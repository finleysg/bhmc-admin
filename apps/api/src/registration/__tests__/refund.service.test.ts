import { BadGatewayException, BadRequestException } from "@nestjs/common"
import Stripe from "stripe"

import type { DrizzleService } from "../../database"
import type { StripeService } from "../../stripe/stripe.service"
import type { PaymentsRepository } from "../repositories/payments.repository"
import { RefundService } from "../services/refund.service"

const fee = (id: number, paymentId: number, amount: string, isPaid = 1) => ({
	id,
	paymentId,
	amount,
	isPaid,
	eventFeeId: 1,
	registrationSlotId: 100,
})

function createService() {
	const tx = { tx: true }
	let nextRefundId = 500
	const repository = {
		lockFeesWithPaymentCode: jest.fn().mockResolvedValue([]),
		createRefund: jest.fn(() => Promise.resolve(nextRefundId++)),
		updatePaymentDetailStatus: jest.fn().mockResolvedValue(undefined),
		deleteRefund: jest.fn().mockResolvedValue(undefined),
		updateRefundCode: jest.fn().mockResolvedValue(undefined),
		findPaymentDetailsByPayment: jest.fn().mockResolvedValue([]),
	}
	const stripe = { createRefund: jest.fn().mockResolvedValue("re_1") }
	const drizzle = {
		db: { transaction: jest.fn((fn: (t: unknown) => Promise<unknown>) => fn(tx)) },
	}
	const service = new RefundService(
		drizzle as unknown as DrizzleService,
		repository as unknown as PaymentsRepository,
		stripe as unknown as StripeService,
	)
	return { service, repository, stripe, tx }
}

const refusal = () =>
	new Stripe.errors.StripeInvalidRequestError({
		type: "invalid_request_error",
		message: "Charge already refunded",
	})

describe("RefundService.refundFees", () => {
	it("records one refund per payment under the lock, then asks Stripe with the refund's id as idempotency key", async () => {
		const { service, repository, stripe, tx } = createService()
		repository.lockFeesWithPaymentCode.mockResolvedValue([
			{ fee: fee(1, 10, "15.00"), paymentCode: "pi_a" },
			{ fee: fee(2, 10, "5.50"), paymentCode: "pi_a" },
			{ fee: fee(3, 20, "15.00"), paymentCode: "pi_b" },
		])

		const issued = await service.refundFees([1, 2, 3], 7)

		expect(issued).toEqual([
			{ refundId: 500, paymentId: 10, amount: 20.5, feeIds: [1, 2] },
			{ refundId: 501, paymentId: 20, amount: 15, feeIds: [3] },
		])
		expect(repository.createRefund).toHaveBeenCalledWith(
			expect.objectContaining({ paymentId: 10, refundAmount: "20.50", issuerId: 7 }),
			tx,
		)
		expect(repository.updatePaymentDetailStatus).toHaveBeenCalledWith([1, 2], false, tx)
		expect(stripe.createRefund).toHaveBeenCalledWith("pi_a", 20.5, "refund-500")
		expect(stripe.createRefund).toHaveBeenCalledWith("pi_b", 15, "refund-501")
		expect(repository.updateRefundCode).toHaveBeenCalledWith(500, "re_1")
	})

	it("skips fees that are unpaid or not paid through Stripe, calling Stripe for nothing", async () => {
		const { service, repository, stripe } = createService()
		repository.lockFeesWithPaymentCode.mockResolvedValue([
			{ fee: fee(1, 10, "15.00", 0), paymentCode: "pi_a" },
			{ fee: fee(2, 20, "15.00"), paymentCode: "Cash" },
		])

		await expect(service.refundFees([1, 2], 7)).resolves.toEqual([])
		expect(repository.createRefund).not.toHaveBeenCalled()
		expect(stripe.createRefund).not.toHaveBeenCalled()
	})

	it("undoes the refund, and those not yet sent, when Stripe refuses", async () => {
		const { service, repository, stripe } = createService()
		repository.lockFeesWithPaymentCode.mockResolvedValue([
			{ fee: fee(1, 10, "15.00"), paymentCode: "pi_a" },
			{ fee: fee(2, 20, "15.00"), paymentCode: "pi_b" },
		])
		stripe.createRefund.mockRejectedValueOnce(refusal())

		await expect(service.refundFees([1, 2], 7)).rejects.toBeInstanceOf(BadRequestException)
		expect(stripe.createRefund).toHaveBeenCalledTimes(1)
		expect(repository.updatePaymentDetailStatus).toHaveBeenCalledWith([1], true, expect.anything())
		expect(repository.updatePaymentDetailStatus).toHaveBeenCalledWith([2], true, expect.anything())
		expect(repository.deleteRefund).toHaveBeenCalledWith(500, expect.anything())
		expect(repository.deleteRefund).toHaveBeenCalledWith(501, expect.anything())
	})

	it("leaves the refund pending when Stripe's answer is unknown, undoing only those not yet sent", async () => {
		const { service, repository, stripe } = createService()
		repository.lockFeesWithPaymentCode.mockResolvedValue([
			{ fee: fee(1, 10, "15.00"), paymentCode: "pi_a" },
			{ fee: fee(2, 20, "15.00"), paymentCode: "pi_b" },
		])
		stripe.createRefund.mockRejectedValueOnce(new Error("socket hang up"))

		await expect(service.refundFees([1, 2], 7)).rejects.toBeInstanceOf(BadGatewayException)
		expect(repository.deleteRefund).toHaveBeenCalledTimes(1)
		expect(repository.deleteRefund).toHaveBeenCalledWith(501, expect.anything())
		expect(repository.updatePaymentDetailStatus).not.toHaveBeenCalledWith(
			[1],
			true,
			expect.anything(),
		)
	})
})

describe("RefundService.processRefunds", () => {
	it("refunds all of a payment's fees when none are given", async () => {
		const { service, repository } = createService()
		repository.findPaymentDetailsByPayment.mockResolvedValue([fee(1, 10, "15.00")])
		repository.lockFeesWithPaymentCode.mockResolvedValue([
			{ fee: fee(1, 10, "15.00"), paymentCode: "pi_a" },
		])

		await service.processRefunds([{ paymentId: 10, registrationFeeIds: [] }], 7)

		expect(repository.lockFeesWithPaymentCode).toHaveBeenCalledWith(expect.anything(), [1])
	})

	it("refuses a fee that is not on the payment named with it, before refunding anything", async () => {
		const { service, repository, stripe } = createService()
		repository.findPaymentDetailsByPayment.mockImplementation((paymentId: number) =>
			Promise.resolve(paymentId === 10 ? [fee(1, 10, "15.00")] : [fee(2, 20, "15.00")]),
		)

		await expect(
			service.processRefunds(
				[
					{ paymentId: 10, registrationFeeIds: [1] },
					{ paymentId: 10, registrationFeeIds: [2] },
				],
				7,
			),
		).rejects.toThrow("Fee 2 is not on payment 10")
		expect(repository.lockFeesWithPaymentCode).not.toHaveBeenCalled()
		expect(stripe.createRefund).not.toHaveBeenCalled()
	})

	it("refuses when nothing is refundable", async () => {
		const { service, repository } = createService()
		repository.findPaymentDetailsByPayment.mockResolvedValue([fee(1, 10, "15.00")])

		await expect(
			service.processRefunds([{ paymentId: 10, registrationFeeIds: [1] }], 7),
		).rejects.toThrow("Nothing to refund")
	})
})
