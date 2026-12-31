import { eq } from "drizzle-orm"

import {
	eventFee,
	payment,
	registration,
	registrationFee,
	registrationSlot,
} from "../../src/database"
import { createTestApp, TestApp } from "./support/app"
import { closeTestDb, resetDb, testDb } from "./support/db"
import { createEvent, createRegistration, createUser, TestUser } from "./support/factories"

describe("paying an emailed payment request", () => {
	let t: TestApp
	let ann: TestUser
	let eventId: number
	let registrationId: number
	let paymentId: number

	beforeAll(async () => {
		t = await createTestApp()
	})

	afterAll(async () => {
		await t.close()
		await closeTestDb()
	})

	/** An admin added Ann, who was emailed a request to pay. */
	beforeEach(async () => {
		await resetDb()
		t.stripe.retrievePaymentIntent.mockReset()
		t.stripe.cancelPaymentIntent.mockReset().mockResolvedValue(undefined)
		t.stripe.updatePaymentIntentAmount
			.mockReset()
			.mockImplementation((id: string) => Promise.resolve({ id, client_secret: `${id}_secret` }))
		t.stripe.createPaymentIntent
			.mockReset()
			.mockResolvedValue({ id: "pi_1", client_secret: "pi_1_secret" })

		ann = await createUser()
		eventId = (await createEvent()).id
		const reg = await createRegistration(eventId, [ann])
		registrationId = reg.id
		await testDb()
			.update(registration)
			.set({ expires: "2099-01-01 00:00:00" })
			.where(eq(registration.id, registrationId))
		await testDb()
			.update(registrationSlot)
			.set({ status: "P" })
			.where(eq(registrationSlot.registrationId, registrationId))
		const [fee] = await testDb().select().from(eventFee).where(eq(eventFee.eventId, eventId))
		const [p] = await testDb().insert(payment).values({
			paymentCode: "Requested",
			confirmed: 0,
			eventId,
			userId: ann.id,
			paymentAmount: fee.amount,
			transactionFee: "0.00",
		})
		paymentId = p.insertId
		await testDb().insert(registrationFee).values({
			isPaid: 0,
			eventFeeId: fee.id,
			paymentId,
			registrationSlotId: reg.slotIds[0],
			amount: fee.amount,
		})
	})

	const openLink = () => t.http(ann).get(`/payments/${paymentId}/admin-payment/${registrationId}`)
	const pay = () =>
		t.http(ann).post(`/payments/${paymentId}/payment-intent`).send({ eventId, registrationId })
	const savedCode = async () =>
		(await testDb().select().from(payment).where(eq(payment.id, paymentId)))[0].paymentCode

	it("opens again after a declined card, and retries the same Stripe payment", async () => {
		await openLink().expect(200)
		await pay().expect(201)
		expect(await savedCode()).toBe("pi_1")

		t.stripe.retrievePaymentIntent.mockResolvedValue({ status: "requires_payment_method" })
		await openLink().expect(200)
		const retry = await pay().expect(201)

		expect(retry.body).toEqual({ id: "pi_1", client_secret: "pi_1_secret" })
		expect(t.stripe.createPaymentIntent).toHaveBeenCalledTimes(1)
		expect(await savedCode()).toBe("pi_1")
		const [reg] = await testDb()
			.select()
			.from(registration)
			.where(eq(registration.id, registrationId))
		expect(reg.expires).toContain("2099-01-01")
	})

	it("doesn't retry for a spot that was released", async () => {
		await pay().expect(201)
		t.stripe.retrievePaymentIntent.mockResolvedValue({ status: "requires_payment_method" })
		await testDb()
			.update(registrationSlot)
			.set({ status: "A", registrationId: null, playerId: null })
			.where(eq(registrationSlot.registrationId, registrationId))

		await pay().expect(409)
		expect(t.stripe.updatePaymentIntentAmount).not.toHaveBeenCalled()
	})

	it("doesn't open or take another payment once Stripe has the money", async () => {
		await pay().expect(201)
		t.stripe.retrievePaymentIntent.mockResolvedValue({ status: "succeeded" })

		const res = await openLink().expect(400)
		expect((res.body as { message: string }).message).toBe("This payment has already been made")
		await pay().expect(400)
		expect(t.stripe.createPaymentIntent).toHaveBeenCalledTimes(1)
	})

	it("leaves one payable Stripe payment when two windows start paying at once", async () => {
		t.stripe.createPaymentIntent.mockImplementationOnce(async () => {
			await pay().expect(201)
			return { id: "pi_late", client_secret: "pi_late_secret" }
		})

		await pay().expect(409)

		expect(await savedCode()).toBe("pi_1")
		expect(t.stripe.cancelPaymentIntent).toHaveBeenCalledWith("pi_late")
	})
})
