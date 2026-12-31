import { eq } from "drizzle-orm"

import {
	EventTypeChoices,
	FeeRestrictionChoices,
	RegistrationStatusChoices,
	RegistrationTypeChoices,
} from "@repo/domain/types"

import {
	eventFee,
	eventSession,
	eventSessionFee,
	payment,
	player,
	registration,
	registrationFee,
	registrationSlot,
} from "../../src/database"
import { CleanupService } from "../../src/registration"
import { createTestApp, TestApp } from "./support/app"
import { closeTestDb, resetDb, testDb } from "./support/db"
import { createEvent, createStart, createUser, holeOf, type TestUser } from "./support/factories"

/** A MySQL datetime some hours from now. */
const inHours = (hours: number) =>
	new Date(Date.now() + hours * 3_600_000).toISOString().slice(0, 19).replace("T", " ")

interface Registration {
	id: number
	slots: { id: number }[]
}

describe("sign-up with nothing to pay", () => {
	let t: TestApp
	let member: TestUser

	beforeAll(async () => {
		t = await createTestApp()
	})

	beforeEach(async () => {
		await resetDb()
		jest.clearAllMocks()
		member = await createUser()
	})

	afterAll(async () => {
		await t.close()
		await closeTestDb()
	})

	/** An open event, its one fee set as given ($0 and required unless told otherwise). */
	async function freeEvent(
		fee: Partial<typeof eventFee.$inferInsert> = {},
		overrides: Parameters<typeof createEvent>[0] = {},
	) {
		const event = await createEvent({
			canChoose: 0,
			signupStart: inHours(-1),
			signupEnd: inHours(24),
			maximumSignupGroupSize: 4,
			...overrides,
		})
		await testDb()
			.update(eventFee)
			.set({ amount: "0.00", ...fee })
			.where(eq(eventFee.eventId, event.id))
		const [row] = await testDb().select().from(eventFee).where(eq(eventFee.eventId, event.id))
		return { ...event, feeId: row.id }
	}

	async function signUp(
		event: { id: number; courseId?: number },
		slotIds: number[] = [],
		sessionId?: number,
	) {
		const res = await t
			.http(member)
			.post("/registration")
			.send({
				eventId: event.id,
				slotIds,
				courseId: slotIds.length ? event.courseId : undefined,
				sessionId,
			})
			.expect(201)
		return res.body as Registration
	}

	async function pay(eventId: number, details: [slotId: number, feeId: number, amount: number][]) {
		const res = await t
			.http(member)
			.post("/payments")
			.send({
				eventId,
				eventType: EventTypeChoices.WEEKNIGHT,
				paymentDetails: details.map(([registrationSlotId, eventFeeId, amount]) => ({
					registrationSlotId,
					eventFeeId,
					amount,
				})),
			})
			.expect(201)
		return (res.body as { id: number }).id
	}

	const complete = (paymentId: number, registrationId: number, user = member) =>
		t.http(user).post(`/payments/${paymentId}/complete-free`).send({ registrationId })

	const slotsOf = (registrationId: number) =>
		testDb()
			.select()
			.from(registrationSlot)
			.where(eq(registrationSlot.registrationId, registrationId))

	it("reserves the players' spots, which the clean-up then leaves alone", async () => {
		const event = await freeEvent()
		const friend = await createUser()
		const reg = await signUp(event)
		await t
			.http(member)
			.patch(`/registration/slots/${reg.slots[1].id}`)
			.send({ playerId: friend.playerId })
			.expect(200)
		const paymentId = await pay(event.id, [
			[reg.slots[0].id, event.feeId, 0],
			[reg.slots[1].id, event.feeId, 0],
		])

		await complete(paymentId, reg.id).expect(201)
		await t.app.get(CleanupService, { strict: false }).cleanUpExpired()

		const slots = await slotsOf(reg.id)
		expect(slots.map((s) => [s.playerId, s.status])).toEqual([
			[member.playerId, RegistrationStatusChoices.RESERVED],
			[friend.playerId, RegistrationStatusChoices.RESERVED],
		])
		const [group] = await testDb().select().from(registration).where(eq(registration.id, reg.id))
		expect(group).toMatchObject({ userId: member.id, expires: null })
		const [paid] = await testDb().select().from(payment).where(eq(payment.id, paymentId))
		expect(paid).toMatchObject({
			confirmed: 1,
			paymentCode: "Free",
			paymentAmount: "0.00",
			transactionFee: "0.00",
		})
		const fees = await testDb()
			.select()
			.from(registrationFee)
			.where(eq(registrationFee.paymentId, paymentId))
		expect(fees.map((f) => f.isPaid)).toEqual([1, 1])
		expect(t.stripe.createPaymentIntent).not.toHaveBeenCalled()
		expect(t.mail.sendRegistrationConfirmation).toHaveBeenCalledTimes(1)

		// The browser retries when it loses our answer: same result, no second email.
		await complete(paymentId, reg.id).expect(201)
		expect(t.mail.sendRegistrationConfirmation).toHaveBeenCalledTimes(1)
	})

	it("reserves a chosen start and reopens the spots not used", async () => {
		const event = await freeEvent({}, { canChoose: 1 })
		const hole = await holeOf(event.courseId)
		const slotIds = await createStart(event.id, hole.id, 0, 3)
		const reg = await signUp(event, slotIds)
		const paymentId = await pay(event.id, [[reg.slots[0].id, event.feeId, 0]])

		await complete(paymentId, reg.id).expect(201)

		const slots = await testDb()
			.select()
			.from(registrationSlot)
			.where(eq(registrationSlot.eventId, event.id))
			.orderBy(registrationSlot.id)
		expect(slots.map((s) => [s.registrationId, s.playerId, s.status])).toEqual([
			[reg.id, member.playerId, RegistrationStatusChoices.RESERVED],
			[null, null, RegistrationStatusChoices.AVAILABLE],
			[null, null, RegistrationStatusChoices.AVAILABLE],
		])
	})

	it("confirms a sign-up that picks none of an event's optional fees", async () => {
		const event = await freeEvent({ amount: "10.00", isRequired: 0 })
		const reg = await signUp(event)
		const paymentId = await pay(event.id, [])

		await complete(paymentId, reg.id).expect(201)

		expect((await slotsOf(reg.id)).map((s) => s.status)).toEqual([
			RegistrationStatusChoices.RESERVED,
		])
		expect(t.mail.sendRegistrationConfirmation).toHaveBeenCalledTimes(1)
		expect(t.mail.sendRegistrationUpdate).not.toHaveBeenCalled()
	})

	it("is free for a member and not for a guest when only members are free", async () => {
		const event = await freeEvent(
			{
				amount: "20.00",
				overrideAmount: "0.00",
				overrideRestriction: FeeRestrictionChoices.MEMBERS,
			},
			{ registrationType: RegistrationTypeChoices.OPEN },
		)
		const reg = await signUp(event)
		const paymentId = await pay(event.id, [[reg.slots[0].id, event.feeId, 0]])

		await testDb().update(player).set({ isMember: 0 }).where(eq(player.id, member.playerId))
		await complete(paymentId, reg.id).expect(400)
		await testDb().update(player).set({ isMember: 1 }).where(eq(player.id, member.playerId))
		await complete(paymentId, reg.id).expect(201)
	})

	it("uses the session's fees", async () => {
		const event = await freeEvent({ amount: "15.00" })
		const [session] = await testDb()
			.insert(eventSession)
			.values({ eventId: event.id, name: "Free", registrationLimit: 10, displayOrder: 1 })
		await testDb()
			.insert(eventSessionFee)
			.values({ sessionId: session.insertId, eventFeeId: event.feeId, amount: "0.00" })
		const reg = await signUp(event, [], session.insertId)
		const paymentId = await pay(event.id, [[reg.slots[0].id, event.feeId, 0]])

		await complete(paymentId, reg.id).expect(201)
	})

	it("refuses when a required or chosen fee is due, and leaves the spots held", async () => {
		const event = await freeEvent({ amount: "15.00" })
		const reg = await signUp(event)
		const without = await pay(event.id, [])
		const withFee = await pay(event.id, [[reg.slots[0].id, event.feeId, 15]])

		await complete(without, reg.id).expect(400)
		await complete(withFee, reg.id).expect(400)

		const slots = await slotsOf(reg.id)
		expect(slots.every((s) => s.status === RegistrationStatusChoices.PENDING)).toBe(true)
		const payments = await testDb().select().from(payment)
		expect(payments.map((p) => p.confirmed)).toEqual([0, 0])
		expect(t.mail.sendRegistrationConfirmation).not.toHaveBeenCalled()
	})

	it("refuses another member's payment, a group they aren't in, and a group released", async () => {
		const event = await freeEvent()
		const reg = await signUp(event)
		const paymentId = await pay(event.id, [])
		const other = await createUser()
		await complete(paymentId, reg.id, other).expect(403)

		await t.http(member).put(`/registration/${reg.id}/cancel`).send({ reason: "user" }).expect(200)
		await complete(paymentId, reg.id).expect(404)
	})

	it("closes a card payment the member started before taking off its fee", async () => {
		const event = await freeEvent({ amount: "10.00", isRequired: 0 })
		const reg = await signUp(event)
		const paymentId = await pay(event.id, [[reg.slots[0].id, event.feeId, 10]])
		t.stripe.createPaymentIntent.mockResolvedValueOnce({ id: "pi_1", client_secret: "s" })
		await t
			.http(member)
			.post(`/payments/${paymentId}/payment-intent`)
			.send({ eventId: event.id, registrationId: reg.id })
			.expect(201)
		await t
			.http(member)
			.put(`/payments/${paymentId}`)
			.send({ eventId: event.id, userId: member.id, paymentDetails: [] })
			.expect(200)

		t.stripe.retrievePaymentIntent.mockResolvedValueOnce({ status: "processing" })
		await complete(paymentId, reg.id).expect(409)
		t.stripe.retrievePaymentIntent.mockResolvedValueOnce({ status: "requires_payment_method" })
		await complete(paymentId, reg.id).expect(201)

		expect(t.stripe.cancelPaymentIntent).toHaveBeenCalledWith("pi_1")
		expect((await slotsOf(reg.id)).map((s) => s.status)).toEqual([
			RegistrationStatusChoices.RESERVED,
		])
	})

	it("reserves players added later, and forgets a change that changed nothing", async () => {
		const event = await freeEvent()
		const reg = await signUp(event)
		await complete(await pay(event.id, [[reg.slots[0].id, event.feeId, 0]]), reg.id).expect(201)

		const friend = await createUser()
		const added = await t
			.http(member)
			.put(`/registration/${reg.id}/add-players`)
			.send({ players: [{ id: friend.playerId }] })
			.expect(200)
		const slot = (added.body as { slots: { id: number; playerId: number }[] }).slots.find(
			(s) => s.playerId === friend.playerId,
		)!
		await complete(await pay(event.id, [[slot.id, event.feeId, 0]]), reg.id).expect(201)
		expect((await slotsOf(reg.id)).map((s) => s.status)).toEqual([
			RegistrationStatusChoices.RESERVED,
			RegistrationStatusChoices.RESERVED,
		])

		await complete(await pay(event.id, []), reg.id).expect(201)
		expect(await testDb().select().from(payment)).toHaveLength(2)
	})

	it("doesn't let an admin request a payment of nothing", async () => {
		const event = await freeEvent()
		const admin = await createUser({ roles: ["event-admin"] })
		const add = (payment: string) =>
			t
				.http(admin)
				.post(`/events/${event.id}/players`)
				.send({ players: [{ playerId: member.playerId, feeIds: [] }], payment })
		await add("request").expect(400)
		await add("later").expect(201)
	})
})
