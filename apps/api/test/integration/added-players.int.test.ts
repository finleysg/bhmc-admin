import { eq } from "drizzle-orm"

import { RegistrationStatusChoices, type RegistrationWithSlots } from "@repo/domain/types"

import {
	eventFee,
	payment,
	registration,
	registrationChangeLog,
	registrationFee,
	registrationSlot,
} from "../../src/database"
import { CleanupService } from "../../src/registration/services/cleanup.service"
import { PaymentsService } from "../../src/registration/services/payments.service"
import { StalePaymentService } from "../../src/registration/services/stale-payment.service"
import { createTestApp, TestApp } from "./support/app"
import { closeTestDb, resetDb, testDb } from "./support/db"
import {
	createEvent,
	createRegistration,
	createStart,
	createUser,
	holeOf,
	payFee,
	placeGroup,
	TestUser,
} from "./support/factories"

const { AVAILABLE, PENDING, AWAITING_PAYMENT, RESERVED } = RegistrationStatusChoices

const at = (minutesFromNow: number) =>
	new Date(Date.now() + minutesFromNow * 60_000).toISOString().slice(0, 19).replace("T", " ")

describe("Players a member adds to their group", () => {
	let t: TestApp

	beforeAll(async () => {
		t = await createTestApp()
	})

	beforeEach(async () => {
		await resetDb()
		jest.clearAllMocks()
	})

	afterAll(async () => {
		await t.close()
		await closeTestDb()
	})

	const db = () => testDb()

	const group = async (id: number) => {
		const [reg] = await db().select().from(registration).where(eq(registration.id, id))
		return reg
	}
	const slotOf = async (user: TestUser) => {
		const [slot] = await db()
			.select()
			.from(registrationSlot)
			.where(eq(registrationSlot.playerId, user.playerId))
		return slot
	}
	const minutesLeft = (expires: string | null) =>
		(Date.parse(`${expires!.replace(" ", "T")}Z`) - Date.now()) / 60_000

	/** A paid group of two, with room at its start (or in the group, when players don't choose). */
	async function paidGroup(canChoose = true) {
		const evt = await createEvent({
			canChoose: canChoose ? 1 : 0,
			maximumSignupGroupSize: 4,
			teeTimeSplits: "9",
		})
		const [me, partner] = [await createUser(), await createUser()]
		const reg = await createRegistration(evt.id, [me, partner])
		let open: number[] = []
		if (canChoose) {
			const h = await holeOf(evt.courseId)
			await placeGroup(reg.id, evt.courseId, h.id, 0)
			open = await createStart(evt.id, h.id, 0, 2)
		}
		const paid = await payFee(evt.id, me, reg.slotIds[0])
		await payFee(evt.id, partner, reg.slotIds[1])
		return { evt, me, partner, reg, open, paid }
	}

	const add = async (by: TestUser, registrationId: number, players: TestUser[]) => {
		const res = await t
			.http(by)
			.put(`/registration/${registrationId}/add-players`)
			.send({ players: players.map((p) => ({ id: p.playerId })) })
		expect(res.status).toBe(200)
		return res.body as RegistrationWithSlots
	}

	const release = (by: TestUser, registrationId: number, players: TestUser[]) =>
		t
			.http(by)
			.put(`/registration/${registrationId}/release-players`)
			.send({ players: players.map((p) => ({ id: p.playerId })) })

	/** What the site saves when the member continues to payment. */
	async function savePayment(eventId: number, by: TestUser, slotIds: number[]): Promise<number> {
		const [fee] = await db().select().from(eventFee).where(eq(eventFee.eventId, eventId))
		const res = await t
			.http(by)
			.post("/payments")
			.send({
				eventId,
				eventType: "N",
				isUpdate: true,
				paymentDetails: slotIds.map((id) => ({
					eventFeeId: fee.id,
					registrationSlotId: id,
					amount: 15,
				})),
			})
		expect(res.status).toBe(201)
		return (res.body as { id: number }).id
	}

	const startPaying = (eventId: number, by: TestUser, registrationId: number, id: number) => {
		t.stripe.createPaymentIntent.mockResolvedValue({ id: `pi_${id}`, client_secret: "secret" })
		return t.http(by).post(`/payments/${id}/payment-intent`).send({ eventId, registrationId })
	}

	const timeRunsOut = async (registrationId: number) => {
		await db()
			.update(registration)
			.set({ expires: at(-1) })
			.where(eq(registration.id, registrationId))
		return t.app.get(CleanupService).cleanUpExpired()
	}

	it.each([
		{ canChoose: true, minutes: 5 },
		{ canChoose: false, minutes: 15 },
	])(
		"are held for $minutes minutes when players choosing a start is $canChoose",
		async ({ canChoose, minutes }) => {
			const { me, reg } = await paidGroup(canChoose)
			const guest = await createUser()

			const body = await add(me, reg.id, [guest])

			expect(await slotOf(guest)).toMatchObject({ registrationId: reg.id, status: PENDING })
			const left = minutesLeft((await group(reg.id)).expires)
			expect(left).toBeGreaterThan(minutes - 1)
			expect(left).toBeLessThanOrEqual(minutes)
			expect(body.expires).toBeTruthy()
		},
	)

	it("don't shorten a longer hold the group already has", async () => {
		const { me, reg } = await paidGroup()
		await db()
			.update(registration)
			.set({ expires: at(600) })
			.where(eq(registration.id, reg.id))

		await add(me, reg.id, [await createUser()])

		expect(minutesLeft((await group(reg.id)).expires)).toBeGreaterThan(590)
	})

	it.each([true, false])(
		"are released when time runs out, leaving the paid players alone (choosing a start: %s)",
		async (canChoose) => {
			const { evt, me, partner, reg, open, paid } = await paidGroup(canChoose)
			// Added by an admin to settle later: still owed after the cleanup.
			const owed = await payFee(evt.id, partner, reg.slotIds[1], { code: "Pay later" })
			await db().update(payment).set({ confirmed: 0 }).where(eq(payment.id, owed.paymentId))
			const guest = await createUser()
			await add(me, reg.id, [guest])
			const abandoned = await savePayment(evt.id, me, [(await slotOf(guest)).id])

			expect(await timeRunsOut(reg.id)).toBe(1)

			expect(await slotOf(guest)).toBeUndefined()
			if (canChoose) {
				const [freed] = await db()
					.select()
					.from(registrationSlot)
					.where(eq(registrationSlot.id, open[0]))
				expect(freed).toMatchObject({ status: AVAILABLE, registrationId: null })
			}
			expect(await slotOf(me)).toMatchObject({ registrationId: reg.id, status: RESERVED })
			expect(await slotOf(partner)).toMatchObject({ registrationId: reg.id, status: RESERVED })
			expect(await group(reg.id)).toMatchObject({ userId: me.id, expires: null })
			const payments = (await db().select().from(payment)).map((p) => p.id)
			expect(payments).toEqual(expect.arrayContaining([paid.paymentId, owed.paymentId]))
			expect(payments).not.toContain(abandoned)

			// Too late to pay: nobody is charged for a spot they lost.
			expect((await startPaying(evt.id, me, reg.id, abandoned)).status).toBe(404)
			expect(t.stripe.createPaymentIntent).not.toHaveBeenCalled()
		},
	)

	it("stay once they are paid for", async () => {
		const { evt, me, reg } = await paidGroup()
		const guest = await createUser()
		await add(me, reg.id, [guest])
		const id = await savePayment(evt.id, me, [(await slotOf(guest)).id])

		expect((await startPaying(evt.id, me, reg.id, id)).status).toBe(201)
		expect(await slotOf(guest)).toMatchObject({ status: AWAITING_PAYMENT })
		expect(await group(reg.id)).toMatchObject({ expires: null })

		await t.app.get(PaymentsService).paymentConfirmed(reg.id, id)
		expect(await slotOf(guest)).toMatchObject({ status: RESERVED })
		expect(await t.app.get(CleanupService).cleanUpExpired()).toBe(0)
	})

	it("aren't reserved by another payment of the group", async () => {
		const { evt, me, partner, reg } = await paidGroup()
		const guest = await createUser()
		await add(me, reg.id, [guest])
		const skins = await savePayment(evt.id, partner, [reg.slotIds[1]])

		expect((await startPaying(evt.id, partner, reg.id, skins)).status).toBe(201)
		await t.app.get(PaymentsService).paymentConfirmed(reg.id, skins)

		expect(await slotOf(guest)).toMatchObject({ status: PENDING })
		expect((await group(reg.id)).expires).not.toBeNull()
	})

	it("keep their time limit when players another member added are paid for", async () => {
		const { evt, me, partner, reg } = await paidGroup()
		const [mine, theirs] = [await createUser(), await createUser()]
		await add(me, reg.id, [mine])
		await add(partner, reg.id, [theirs])
		const id = await savePayment(evt.id, me, [(await slotOf(mine)).id])
		expect((await startPaying(evt.id, me, reg.id, id)).status).toBe(201)

		await t.app.get(PaymentsService).paymentConfirmed(reg.id, id)

		expect(await slotOf(mine)).toMatchObject({ status: RESERVED })
		expect(await slotOf(theirs)).toMatchObject({ status: PENDING })
		expect((await group(reg.id)).expires).not.toBeNull()
	})

	it("are released when their payment is started and abandoned", async () => {
		const { evt, me, partner, reg, paid } = await paidGroup()
		const owed = await payFee(evt.id, partner, reg.slotIds[1], { code: "Pay later" })
		await db()
			.update(payment)
			.set({ confirmed: 0, paymentDate: null })
			.where(eq(payment.id, owed.paymentId))
		const guest = await createUser()
		await add(me, reg.id, [guest])
		const id = await savePayment(evt.id, me, [(await slotOf(guest)).id])
		expect((await startPaying(evt.id, me, reg.id, id)).status).toBe(201)
		await db()
			.update(registration)
			.set({ createdDate: at(-120) })
		await db()
			.update(payment)
			.set({ paymentDate: at(-120) })
			.where(eq(payment.id, id))
		t.stripe.retrievePaymentIntent.mockResolvedValue({
			status: "requires_payment_method",
			created: Date.now() / 1000 - 7200,
		})

		expect(await t.app.get(StalePaymentService).notifyStalePayments()).toBe(1)
		expect(t.stripe.cancelPaymentIntent.mock.calls).toEqual([[`pi_${id}`]])
		expect(await timeRunsOut(reg.id)).toBe(1)

		expect(await slotOf(guest)).toBeUndefined()
		expect(await slotOf(me)).toMatchObject({ status: RESERVED })
		expect(await slotOf(partner)).toMatchObject({ status: RESERVED })
		expect(await group(reg.id)).toMatchObject({ userId: me.id, expires: null })
		const payments = (await db().select().from(payment)).map((p) => p.id)
		expect(payments).toEqual(expect.arrayContaining([paid.paymentId, owed.paymentId]))
		expect(payments).not.toContain(id)
	})

	it("can't be paid for once their spot is released", async () => {
		const { evt, me, reg, open } = await paidGroup()
		const guest = await createUser()
		await add(me, reg.id, [guest])
		expect(await timeRunsOut(reg.id)).toBe(1)
		const late = await savePayment(evt.id, me, [open[0]])

		const res = await startPaying(evt.id, me, reg.id, late)

		expect(res.status).toBe(409)
		expect(t.stripe.createPaymentIntent).not.toHaveBeenCalled()
	})

	it.each([true, false])(
		"are released right away when the member cancels (choosing a start: %s)",
		async (canChoose) => {
			const { evt, me, partner, reg } = await paidGroup(canChoose)
			const guest = await createUser()
			await add(me, reg.id, [guest])
			const saved = await savePayment(evt.id, me, [(await slotOf(guest)).id])

			// Paid players are never released, even when asked for.
			const res = await release(me, reg.id, [guest, partner])

			expect(res.status).toBe(200)
			expect(await slotOf(guest)).toBeUndefined()
			expect(await slotOf(partner)).toMatchObject({ status: RESERVED })
			expect(await group(reg.id)).toMatchObject({ userId: me.id, expires: null })
			expect(await db().select().from(payment).where(eq(payment.id, saved))).toEqual([])
			expect(await db().select().from(registrationFee)).toHaveLength(2)
			const log = await db().select().from(registrationChangeLog)
			expect(log.find((l) => l.action === "cancel")).toMatchObject({
				actorId: me.id,
				details: { players: [`Test ${guest.lastName}`] },
			})

			// Canceling again, or after time ran out, is fine.
			expect((await release(me, reg.id, [guest])).status).toBe(200)
		},
	)

	it("leaves players another member added when one cancels", async () => {
		const { me, partner, reg } = await paidGroup()
		const [mine, theirs] = [await createUser(), await createUser()]
		await add(me, reg.id, [mine])
		await add(partner, reg.id, [theirs])

		await release(me, reg.id, [mine])

		expect(await slotOf(mine)).toBeUndefined()
		expect(await slotOf(theirs)).toMatchObject({ status: PENDING })
		expect((await group(reg.id)).expires).not.toBeNull()
	})

	it("can't be canceled once paying has started, or by someone outside the group", async () => {
		const { evt, me, reg } = await paidGroup()
		const guest = await createUser()
		await add(me, reg.id, [guest])
		expect((await release(await createUser(), reg.id, [guest])).status).toBe(403)

		const id = await savePayment(evt.id, me, [(await slotOf(guest)).id])
		await startPaying(evt.id, me, reg.id, id)

		expect((await release(me, reg.id, [guest])).status).toBe(409)
		expect(await slotOf(guest)).toMatchObject({ status: AWAITING_PAYMENT })
	})
})
