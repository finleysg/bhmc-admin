import { eq, sql } from "drizzle-orm"

import {
	event,
	eventFee,
	payment,
	registration,
	registrationFee,
	registrationSlot,
} from "../../src/database"
import { CleanupService, PaymentsService } from "../../src/registration"
import { StalePaymentService } from "../../src/registration/services/stale-payment.service"
import { createTestApp, TestApp } from "./support/app"
import { closeTestDb, resetDb, testDb } from "./support/db"
import { createEvent, createUser, payFee, TestUser } from "./support/factories"

const inHours = (hours: number) => new Date(Date.now() + hours * 3_600_000)
const dbTime = (date: Date) => date.toISOString().slice(0, 19).replace("T", " ")

describe("payments started and never finished", () => {
	let t: TestApp
	let ann: TestUser
	let bob: TestUser
	let eventId: number
	let feeId: number

	beforeAll(async () => {
		t = await createTestApp()
	})

	afterAll(async () => {
		await t.close()
		await closeTestDb()
	})

	/** An event without tee times, which makes the slots as players sign up. */
	beforeEach(async () => {
		await resetDb()
		t.mail.sendStalePaymentNotification.mockReset().mockResolvedValue(undefined)
		t.mail.sendUnrecordedPaymentAlert.mockReset().mockResolvedValue(undefined)
		t.stripe.cancelPaymentIntent.mockReset().mockResolvedValue(undefined)
		t.stripe.createPaymentIntent
			.mockReset()
			.mockResolvedValue({ id: "pi_open", client_secret: "secret" })
		stripeSays("requires_payment_method", -2)
		ann = await createUser()
		bob = await createUser()
		const evt = await createEvent({
			canChoose: 0,
			signupStart: dbTime(inHours(-48)),
			signupEnd: dbTime(inHours(24)),
			maximumSignupGroupSize: 2,
		})
		eventId = evt.id
		const [fee] = await testDb().select().from(eventFee).where(eq(eventFee.eventId, eventId))
		feeId = fee.id
	})

	const stripeSays = (status: string, startedHours: number) =>
		t.stripe.retrievePaymentIntent
			.mockReset()
			.mockResolvedValue({ status, created: Math.floor(inHours(startedHours).getTime() / 1000) })

	const signUp = () => t.http(ann).post("/registration").send({ eventId, slotIds: [] })

	const startPaying = async (registrationId: number, paymentId: number) =>
		t
			.http(ann)
			.post(`/payments/${paymentId}/payment-intent`)
			.send({ eventId, registrationId })
			.expect(201)

	/** Ann signs up and submits a payment; the rows are then dated two hours back. */
	async function abandonPayment(): Promise<number> {
		const reg = (await signUp().expect(201)).body as { id: number; slots: { id: number }[] }
		const paid = await t
			.http(ann)
			.post("/payments")
			.send({
				eventId,
				eventType: "N",
				paymentDetails: [{ eventFeeId: feeId, registrationSlotId: reg.slots[0].id, amount: 15 }],
			})
			.expect(201)
		await startPaying(reg.id, (paid.body as { id: number }).id)
		await testDb()
			.update(registration)
			.set({ createdDate: dbTime(inHours(-2)) })
		await testDb()
			.update(payment)
			.set({ paymentDate: dbTime(inHours(-2)) })
		return reg.id
	}

	/** The hourly job, then the one that releases expired holds, a second later. */
	async function runJobs(): Promise<void> {
		await t.app.get(StalePaymentService, { strict: false }).notifyStalePayments()
		await testDb()
			.update(registration)
			.set({ expires: sql`DATE_SUB(${registration.expires}, INTERVAL 1 SECOND)` })
		await t.app.get(CleanupService, { strict: false }).cleanUpExpired()
	}

	const slotsOf = (registrationId: number) =>
		testDb()
			.select()
			.from(registrationSlot)
			.where(eq(registrationSlot.registrationId, registrationId))

	it("cancels the payment, tells the member, and lets them sign up again", async () => {
		const registrationId = await abandonPayment()

		await runJobs()

		expect(t.stripe.cancelPaymentIntent.mock.calls).toEqual([["pi_open"]])
		expect(t.mail.sendStalePaymentNotification).toHaveBeenCalledTimes(1)
		expect(t.mail.sendStalePaymentNotification).toHaveBeenCalledWith(
			expect.arrayContaining([ann.email]),
			expect.objectContaining({
				registrationId,
				paymentCode: "pi_open",
				players: [`${ann.firstName} ${ann.lastName}`],
			}),
		)
		expect(await slotsOf(registrationId)).toEqual([])
		expect(await testDb().select().from(payment)).toEqual([])
		await signUp().expect(201)
	})

	const expectUntouched = async (registrationId: number) => {
		expect(t.stripe.cancelPaymentIntent).not.toHaveBeenCalled()
		expect(t.mail.sendStalePaymentNotification).not.toHaveBeenCalled()
		expect((await slotsOf(registrationId)).map((s) => s.status)).toContain("X")
		expect(await testDb().select().from(payment)).toHaveLength(1)
	}

	it("leaves a payment started again within the hour", async () => {
		const registrationId = await abandonPayment()
		stripeSays("requires_payment_method", -0.5)

		await runJobs()

		await expectUntouched(registrationId)
	})

	it.each(["succeeded", "processing"])("leaves a payment that is %s at Stripe", async (status) => {
		const registrationId = await abandonPayment()
		stripeSays(status, -2)

		await runJobs()

		await expectUntouched(registrationId)
	})

	it("tells the admin, once, about a payment that was paid but isn't recorded", async () => {
		// Its own payment: the admin is told of each just once while the API runs.
		t.stripe.createPaymentIntent.mockResolvedValue({ id: "pi_unrecorded", client_secret: "s" })
		const registrationId = await abandonPayment()
		const [open] = await testDb().select().from(payment)
		stripeSays("succeeded", -2)

		await runJobs()
		await runJobs()

		await expectUntouched(registrationId)
		expect(t.mail.sendUnrecordedPaymentAlert).toHaveBeenCalledTimes(1)
		expect(t.mail.sendUnrecordedPaymentAlert).toHaveBeenCalledWith(
			["admin@example.com"],
			expect.objectContaining({
				registrationId,
				paymentId: open.id,
				paymentCode: "pi_unrecorded",
				players: [expect.any(String)],
			}),
		)
	})

	it("keeps the spots when Stripe can't cancel the payment, and tries again next time", async () => {
		const registrationId = await abandonPayment()
		t.stripe.cancelPaymentIntent.mockRejectedValueOnce(new Error("Stripe is down"))

		await runJobs()
		expect(t.mail.sendStalePaymentNotification).not.toHaveBeenCalled()
		expect((await slotsOf(registrationId)).map((s) => s.status)).toContain("X")

		await runJobs()
		expect(await slotsOf(registrationId)).toEqual([])
	})

	it("leaves events that are over", async () => {
		const registrationId = await abandonPayment()
		await testDb()
			.update(event)
			.set({ startDate: "2025-05-05", signupEnd: "2025-05-01 00:00:00" })
			.where(eq(event.id, eventId))

		await runJobs()

		await expectUntouched(registrationId)
	})

	it("keeps a teammate who already paid", async () => {
		const registrationId = await abandonPayment()
		const [annSlot, bobSlot] = await slotsOf(registrationId)
		await testDb()
			.update(registrationSlot)
			.set({ playerId: bob.playerId, status: "R" })
			.where(eq(registrationSlot.id, bobSlot.id))
		const { paymentId } = await payFee(eventId, bob, bobSlot.id)

		await runJobs()

		expect(await slotsOf(registrationId)).toEqual([
			expect.objectContaining({ id: bobSlot.id, playerId: bob.playerId, status: "R" }),
		])
		expect((await testDb().select().from(payment)).map((p) => p.id)).toEqual([paymentId])
		expect(await testDb().select().from(registrationFee)).toEqual([
			expect.objectContaining({ registrationSlotId: bobSlot.id, isPaid: 1 }),
		])
		expect(annSlot.id).not.toBe(bobSlot.id)
	})

	describe("on a payment request", () => {
		/** An admin asks Ann to pay within three days; she starts to, two hours ago. */
		async function abandonRequest() {
			const admin = await createUser({ roles: ["event-admin"] })
			const added = await t
				.http(admin)
				.post(`/events/${eventId}/players`)
				.send({
					players: [{ playerId: ann.playerId, feeIds: [feeId] }],
					payment: "request",
					expiresHours: 72,
				})
				.expect(201)
			const ids = added.body as { registrationId: number; paymentId: number }
			await startPaying(ids.registrationId, ids.paymentId)
			await testDb()
				.update(registration)
				.set({ createdDate: dbTime(inHours(-2)) })
			return ids
		}
		const setExpires = (hours: number) =>
			testDb()
				.update(registration)
				.set({ expires: dbTime(inHours(hours)) })

		it("holds the spot until the request's own time limit", async () => {
			const { registrationId } = await abandonRequest()
			await runJobs()
			await expectUntouched(registrationId)

			await setExpires(-2)
			await runJobs()
			expect(t.stripe.cancelPaymentIntent.mock.calls).toEqual([["pi_open"]])
			expect(await slotsOf(registrationId)).toEqual([])
		})

		it("ends the time limit once paid", async () => {
			const { registrationId, paymentId } = await abandonRequest()

			await t.app
				.get(PaymentsService, { strict: false })
				.paymentConfirmed(registrationId, paymentId)

			const [reg] = await testDb().select().from(registration)
			expect(reg.expires).toBeNull()
			expect((await slotsOf(registrationId)).map((s) => s.status)).toEqual(["R"])
		})
	})
})
