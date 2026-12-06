import { eq } from "drizzle-orm"

import { RegistrationStatusChoices, type EventGroup } from "@repo/domain/types"

import { registrationChangeLog, registrationFee, registrationSlot } from "../../src/database"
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
} from "./support/factories"

const inDays = (days: number) =>
	new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 19).replace("T", " ")

describe("A member managing their own group", () => {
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
	const slot = async (id: number) =>
		(await db().select().from(registrationSlot).where(eq(registrationSlot.id, id)))[0]

	async function myGroup(signupEnd: string | null = inDays(7)) {
		const evt = await createEvent({ signupEnd })
		const h = await holeOf(evt.courseId)
		const [me, partner] = [await createUser(), await createUser()]
		const reg = await createRegistration(evt.id, [me, partner])
		await placeGroup(reg.id, evt.courseId, h.id, 0)
		return { evt, hole: h, me, partner, reg }
	}

	it("sees the group they are in", async () => {
		const { evt, me, reg } = await myGroup()

		const res = await t.http(me).get(`/events/${evt.id}/my-group`)

		expect(res.status).toBe(200)
		expect((res.body as EventGroup).id).toBe(reg.id)
	})

	it("gets a 404 for an event they are not registered for", async () => {
		const { evt } = await myGroup()
		const res = await t.http(await createUser()).get(`/events/${evt.id}/my-group`)
		expect(res.status).toBe(404)
	})

	it("drops a partner before signups end, refunding the partner's Stripe fees", async () => {
		const { evt, me, partner, reg } = await myGroup()
		const paid = await payFee(evt.id, partner, reg.slotIds[1])
		const mine = await payFee(evt.id, me, reg.slotIds[0])
		t.stripe.createRefund.mockResolvedValue("re_1")

		const res = await t
			.http(me)
			.post(`/events/${evt.id}/my-group/drop`)
			.send({ slotIds: [reg.slotIds[1]] })

		expect(res.status).toBe(201)
		expect(await slot(reg.slotIds[1])).toMatchObject({
			status: RegistrationStatusChoices.AVAILABLE,
			playerId: null,
		})
		expect(t.stripe.createRefund).toHaveBeenCalledTimes(1)
		const fees = await db().select().from(registrationFee)
		expect(fees.find((f) => f.id === paid.feeId)).toMatchObject({ isPaid: 0 })
		expect(fees.find((f) => f.id === mine.feeId)).toMatchObject({ isPaid: 1 })
		const [log] = await db().select().from(registrationChangeLog)
		expect(log).toMatchObject({ action: "drop", isAdmin: 0, actorId: me.id })
	})

	it("drops without a refund after signups end", async () => {
		const { evt, me, partner, reg } = await myGroup(inDays(-1))
		await payFee(evt.id, partner, reg.slotIds[1])

		const res = await t
			.http(me)
			.post(`/events/${evt.id}/my-group/drop`)
			.send({ slotIds: [reg.slotIds[1]] })

		expect(res.status).toBe(201)
		expect(t.stripe.createRefund).not.toHaveBeenCalled()
	})

	it("can't drop players of another group", async () => {
		const { evt, me } = await myGroup()
		const theirs = await createRegistration(evt.id, [await createUser()])

		const res = await t
			.http(me)
			.post(`/events/${evt.id}/my-group/drop`)
			.send({ slotIds: [theirs.slotIds[0]] })

		expect(res.status).toBe(400)
		expect(await slot(theirs.slotIds[0])).toMatchObject({
			status: RegistrationStatusChoices.RESERVED,
		})
	})

	it("moves the whole group", async () => {
		const { evt, me, partner, hole: h } = await myGroup()
		const open = await createStart(evt.id, h.id, 1, 4)

		const res = await t
			.http(me)
			.post(`/events/${evt.id}/my-group/move`)
			.send({ holeId: h.id, startingOrder: 1 })

		expect(res.status).toBe(201)
		expect(await slot(open[0])).toMatchObject({ playerId: me.playerId })
		expect(await slot(open[1])).toMatchObject({ playerId: partner.playerId })
	})

	it("replaces a partner", async () => {
		const { evt, me, reg } = await myGroup()
		const sub = await createUser()

		const res = await t
			.http(me)
			.post(`/events/${evt.id}/my-group/replace`)
			.send({ slotId: reg.slotIds[1], playerId: sub.playerId })

		expect(res.status).toBe(201)
		expect(await slot(reg.slotIds[1])).toMatchObject({ playerId: sub.playerId })
	})

	it("can't use the admin endpoints", async () => {
		const { evt, me, reg } = await myGroup()

		const res = await t
			.http(me)
			.post(`/events/${evt.id}/groups/${reg.id}/drop`)
			.send({ slotIds: [reg.slotIds[1]] })

		expect(res.status).toBe(403)
	})

	it("refunds a dropped partner's Stripe fees when the event has no signup end", async () => {
		const { evt, me, partner, reg } = await myGroup(null)
		await payFee(evt.id, partner, reg.slotIds[1])
		t.stripe.createRefund.mockResolvedValue("re_1")

		await t
			.http(me)
			.post(`/events/${evt.id}/my-group/drop`)
			.send({ slotIds: [reg.slotIds[1]] })

		expect(t.stripe.createRefund).toHaveBeenCalledTimes(1)
	})
})
