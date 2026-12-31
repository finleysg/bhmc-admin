import { ConfigService } from "@nestjs/config"

import { MailService } from "../../mail"
import { StripeService } from "../../stripe/stripe.service"
import { PaymentsRepository } from "../repositories/payments.repository"
import { RegistrationRepository } from "../repositories/registration.repository"
import { StalePaymentService } from "../services/stale-payment.service"

const HOUR = 3_600_000
const hoursAgo = (hours: number) => new Date(Date.now() - hours * HOUR)
const dbTime = (date: Date) => date.toISOString().slice(0, 19).replace("T", " ")

const stale = (registrationId: number, paymentUserEmail = "john@example.com") => ({
	registrationId,
	eventName: `Event ${registrationId}`,
	eventDate: "2026-06-15",
	paymentUserEmail,
	createdDate: "2026-06-15 08:00:00",
	players: ["John Smith"],
})

const openPayment = (overrides = {}) => ({
	id: 1,
	paymentCode: "pi_abc123",
	confirmed: 0,
	paymentDate: dbTime(hoursAgo(2)),
	...overrides,
})

const intent = (status: string, startedHoursAgo = 2) => ({
	status,
	created: Math.floor(hoursAgo(startedHoursAgo).getTime() / 1000),
})

describe("StalePaymentService", () => {
	const repository = {
		findStalePaymentProcessingRegistrations: jest.fn(),
		expireAwaitingSlots: jest.fn(),
	}
	const payments = { findPaymentsForRegistration: jest.fn() }
	const stripe = { retrievePaymentIntent: jest.fn(), cancelPaymentIntent: jest.fn() }
	const mail = { sendStalePaymentNotification: jest.fn(), sendUnrecordedPaymentAlert: jest.fn() }
	const config = { getOrThrow: () => "admin@bhmc.org" }
	let service: StalePaymentService

	beforeEach(() => {
		jest.clearAllMocks()
		repository.findStalePaymentProcessingRegistrations.mockResolvedValue([stale(1)])
		repository.expireAwaitingSlots.mockResolvedValue(true)
		payments.findPaymentsForRegistration.mockResolvedValue([openPayment()])
		stripe.retrievePaymentIntent.mockResolvedValue(intent("requires_payment_method"))
		service = new StalePaymentService(
			repository as unknown as RegistrationRepository,
			payments as unknown as PaymentsRepository,
			stripe as unknown as StripeService,
			mail as unknown as MailService,
			config as unknown as ConfigService,
		)
	})

	const expectNothingDone = async () => {
		expect(await service.notifyStalePayments()).toBe(0)
		expect(stripe.cancelPaymentIntent).not.toHaveBeenCalled()
		expect(repository.expireAwaitingSlots).not.toHaveBeenCalled()
		expect(mail.sendStalePaymentNotification).not.toHaveBeenCalled()
	}

	it("does nothing when no stale registrations are found", async () => {
		repository.findStalePaymentProcessingRegistrations.mockResolvedValue([])
		await expectNothingDone()
	})

	it("cancels the payment, expires the hold, and emails the admin and the member", async () => {
		expect(await service.notifyStalePayments()).toBe(1)
		expect(stripe.cancelPaymentIntent).toHaveBeenCalledWith("pi_abc123")
		expect(repository.expireAwaitingSlots).toHaveBeenCalledWith(1)
		expect(mail.sendStalePaymentNotification).toHaveBeenCalledWith(
			["admin@bhmc.org", "john@example.com"],
			expect.objectContaining({
				eventName: "Event 1",
				players: ["John Smith"],
				paymentCode: "pi_abc123",
			}),
		)
	})

	it("emails once when the member is the admin", async () => {
		repository.findStalePaymentProcessingRegistrations.mockResolvedValue([
			stale(1, "admin@bhmc.org"),
		])
		await service.notifyStalePayments()
		expect(mail.sendStalePaymentNotification).toHaveBeenCalledWith(
			["admin@bhmc.org"],
			expect.any(Object),
		)
	})

	it("doesn't cancel a payment that is canceled already", async () => {
		stripe.retrievePaymentIntent.mockResolvedValue(intent("canceled"))
		expect(await service.notifyStalePayments()).toBe(1)
		expect(stripe.cancelPaymentIntent).not.toHaveBeenCalled()
	})

	it.each([
		["was paid", intent("succeeded")],
		["is being processed", intent("processing")],
		["was started within the hour", intent("requires_payment_method", 0.5)],
	])("leaves a payment that %s", async (_, found) => {
		stripe.retrievePaymentIntent.mockResolvedValue(found)
		await expectNothingDone()
	})

	it("emails the admin once about a payment that was paid but isn't recorded", async () => {
		stripe.retrievePaymentIntent.mockResolvedValue(intent("succeeded"))

		await service.notifyStalePayments()
		await service.notifyStalePayments()

		expect(mail.sendUnrecordedPaymentAlert).toHaveBeenCalledTimes(1)
		expect(mail.sendUnrecordedPaymentAlert).toHaveBeenCalledWith(["admin@bhmc.org"], {
			eventName: "Event 1",
			players: ["John Smith"],
			registrationId: 1,
			paymentId: 1,
			paymentCode: "pi_abc123",
		})
	})

	it("tries the alert again when it couldn't be sent", async () => {
		stripe.retrievePaymentIntent.mockResolvedValue(intent("succeeded"))
		mail.sendUnrecordedPaymentAlert.mockRejectedValueOnce(new Error("SMTP error"))

		await service.notifyStalePayments()
		await service.notifyStalePayments()

		expect(mail.sendUnrecordedPaymentAlert).toHaveBeenCalledTimes(2)
	})

	it("leaves a group with another payment begun within the hour", async () => {
		payments.findPaymentsForRegistration.mockResolvedValue([
			openPayment(),
			openPayment({ id: 2, paymentCode: "pending", paymentDate: dbTime(hoursAgo(0.5)) }),
		])
		await expectNothingDone()
	})

	it("leaves a registration whose payment is confirmed", async () => {
		payments.findPaymentsForRegistration.mockResolvedValue([
			openPayment({ paymentCode: "Waived", confirmed: 1 }),
		])
		await expectNothingDone()
	})

	it("sends no email when the slots were just paid for", async () => {
		repository.expireAwaitingSlots.mockResolvedValue(false)
		expect(await service.notifyStalePayments()).toBe(0)
		expect(mail.sendStalePaymentNotification).not.toHaveBeenCalled()
	})

	it("goes on to the next registration when Stripe or an email fails", async () => {
		repository.findStalePaymentProcessingRegistrations.mockResolvedValue([
			stale(1),
			stale(2),
			stale(3),
		])
		stripe.cancelPaymentIntent.mockRejectedValueOnce(new Error("Stripe is down"))
		mail.sendStalePaymentNotification.mockRejectedValueOnce(new Error("SMTP error"))

		expect(await service.notifyStalePayments()).toBe(2)
		expect(repository.expireAwaitingSlots.mock.calls).toEqual([[2], [3]])
		expect(mail.sendStalePaymentNotification).toHaveBeenCalledTimes(2)
	})
})
