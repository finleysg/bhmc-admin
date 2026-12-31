import { eq } from "drizzle-orm"

import type { CheckInPlayer, EventCheckIn, FinanceReport } from "@repo/domain/types"

import {
	adminAuditEntry,
	event,
	eventFee,
	eventPairing,
	feeType,
	hole,
	payment,
	registration,
	registrationFee,
	registrationSlot,
	round,
	tee,
} from "../../src/database"
import { CleanupService } from "../../src/registration"
import { createTestApp, TestApp } from "./support/app"
import { closeTestDb, resetDb, testDb } from "./support/db"
import { createEvent, createRegistration, createUser, payFee, TestUser } from "./support/factories"

describe("check-in", () => {
	let t: TestApp
	let starter: TestUser
	let ann: TestUser
	let bob: TestUser
	let eventId: number
	let courseId: number
	let entryFeeId: number
	let skinsId: number
	let registrationId: number
	let annSlot: number
	let bobSlot: number

	beforeAll(async () => {
		t = await createTestApp()
	})

	afterAll(async () => {
		await t.close()
		await closeTestDb()
	})

	/** An event with a $15 required fee and $10 optional skins; Ann and Bob signed up together. */
	beforeEach(async () => {
		await resetDb()
		t.stripe.retrievePaymentIntent.mockReset()
		t.stripe.cancelPaymentIntent.mockReset().mockResolvedValue(undefined)
		starter = await createUser({ roles: ["starter"] })
		ann = await createUser()
		bob = await createUser()
		const evt = await createEvent()
		eventId = evt.id
		courseId = evt.courseId
		const [entry] = await testDb().select().from(eventFee).where(eq(eventFee.eventId, eventId))
		entryFeeId = entry.id
		const [type] = await testDb()
			.insert(feeType)
			.values({ name: "Skins", code: "S", payout: "Cash", restriction: "None" })
		const [skins] = await testDb().insert(eventFee).values({
			eventId,
			feeTypeId: type.insertId,
			amount: "10.00",
			isRequired: 0,
			displayOrder: 2,
		})
		skinsId = skins.insertId
		const reg = await createRegistration(eventId, [ann, bob])
		registrationId = reg.id
		;[annSlot, bobSlot] = reg.slotIds
	})

	const checkIn = async (query = "") =>
		(await t.http(starter).get(`/check-in/${eventId}${query}`).expect(200)).body as EventCheckIn
	const playerOf = async (user: TestUser): Promise<CheckInPlayer> =>
		(await checkIn()).groups.flatMap((g) => g.players).find((p) => p.playerId === user.playerId)!
	const states = async (user: TestUser) => (await playerOf(user)).fees.map((f) => f.state)
	const record = (slotId: number, eventFeeIds: number[], amount: number) =>
		t.http(starter).post(`/check-in/${eventId}/slots/${slotId}/cash`).send({ eventFeeIds, amount })

	/** An unconfirmed payment holding the entry fee and skins of each slot. */
	async function openPayment(code: string, slotIds: number[]) {
		const [p] = await testDb()
			.insert(payment)
			.values({
				paymentCode: code,
				paymentKey: "secret",
				confirmed: 0,
				eventId,
				userId: ann.id,
				paymentAmount: (25 * slotIds.length).toFixed(2),
				transactionFee: "1.00",
			})
		await testDb()
			.insert(registrationFee)
			.values(
				slotIds.flatMap((slotId) =>
					[
						[entryFeeId, "15.00"],
						[skinsId, "10.00"],
					].map(([eventFeeId, amount]) => ({
						isPaid: 0,
						eventFeeId: Number(eventFeeId),
						paymentId: p.insertId,
						registrationSlotId: slotId,
						amount: String(amount),
					})),
				),
			)
		return p.insertId
	}

	const hold = async (expires: string) => {
		await testDb()
			.update(registrationSlot)
			.set({ status: "P" })
			.where(eq(registrationSlot.registrationId, registrationId))
		await testDb().update(registration).set({ expires }).where(eq(registration.id, registrationId))
	}
	const statusOf = async (slotId: number) =>
		(await testDb().select().from(registrationSlot).where(eq(registrationSlot.id, slotId)))[0]
			?.status

	describe("groups", () => {
		async function teeSheet(
			rows: { user: TestUser; time: string; group: string }[],
			date: string,
			roundNumber = 1,
		) {
			const [r] = await testDb()
				.insert(round)
				.values({ eventId, roundNumber, roundDate: date, ggId: date })
			const [h] = await testDb().select().from(hole).where(eq(hole.courseId, courseId))
			const [te] = await testDb().select().from(tee).where(eq(tee.courseId, courseId))
			await testDb()
				.insert(eventPairing)
				.values(
					rows.map(({ user, time, group }) => ({
						eventId,
						roundId: r.insertId,
						playerId: user.playerId,
						courseId,
						teeId: te.id,
						holeId: h.id,
						teeTime: time,
						groupGgid: group,
						pairingGroupId: group,
					})),
				)
			return r.insertId
		}

		it("come from the tee sheet in tee order, then players missing from it", async () => {
			const guest = await createUser()
			await teeSheet(
				[
					{ user: bob, time: "10:00 AM", group: "late" },
					{ user: guest, time: " 9:51 AM", group: "early" },
				],
				"2027-05-05",
			)
			const { groups } = await checkIn()
			expect(groups.map((g) => [g.start, g.onTeeSheet])).toEqual([
				["9:51 AM", true],
				["10:00 AM", true],
				[null, false],
			])
			// On the tee sheet but not registered here.
			expect(groups[0].players[0].slotId).toBeNull()
			expect(groups[2].players[0].playerId).toBe(ann.playerId)
		})

		it("shows the round asked for", async () => {
			await teeSheet([{ user: ann, time: "8:00 AM", group: "a" }], "2027-05-05")
			const second = await teeSheet([{ user: ann, time: "9:00 AM", group: "b" }], "2027-05-06", 2)
			expect((await checkIn()).groups[0].start).toBe("8:00 AM")
			expect((await checkIn(`?round=${second}`)).groups[0].start).toBe("9:00 AM")
		})
	})

	it("tells paid, waived, owed, unfinished and optional fees apart", async () => {
		expect(await states(ann)).toEqual(["owed", "none"])
		await payFee(eventId, ann, annSlot)
		expect(await states(ann)).toEqual(["paid", "none"])

		await openPayment("pending", [bobSlot])
		expect(await states(bob)).toEqual(["owed", "started"])
		await testDb()
			.update(payment)
			.set({ paymentCode: "Requested" })
			.where(eq(payment.userId, ann.id))
		await testDb().update(payment).set({ confirmed: 0 })
		expect(await states(bob)).toEqual(["owed", "owed"])
		await testDb().update(payment).set({ paymentCode: "Waived", confirmed: 1 })
		expect(await states(bob)).toEqual(["waived", "waived"])
	})

	it("records cash as paid, audited, and counted as cash in the finance report", async () => {
		await record(annSlot, [entryFeeId, skinsId], 25).expect(204)

		expect(await states(ann)).toEqual(["paid", "paid"])
		expect(await states(bob)).toEqual(["owed", "none"])
		expect(await testDb().select().from(adminAuditEntry)).toEqual([
			expect.objectContaining({ operation: "check-in.cash.record", actorId: starter.id, eventId }),
		])
		const admin = await createUser({ roles: ["event-admin"] })
		const res = await t.http(admin).get(`/reports/events/${eventId}/finance`).expect(200)
		const paid = (res.body as FinanceReport).sections.find((s) => s.title === "How it was paid")!
		expect(paid.lines.find((l) => l.label === "Cash")?.amount).toBe(25)
	})

	it("refuses a wrong total, a fee already paid, and another event's fee", async () => {
		await record(annSlot, [entryFeeId], 10).expect(409)
		const other = await createEvent()
		const [otherFee] = await testDb().select().from(eventFee).where(eq(eventFee.eventId, other.id))
		await record(annSlot, [otherFee.id], 15).expect(400)
		await record(annSlot, [entryFeeId], 15).expect(204)
		await record(annSlot, [entryFeeId], 15).expect(409)
		expect(await testDb().select().from(payment)).toHaveLength(1)
	})

	it("records once when tapped twice at the same time", async () => {
		const both = await Promise.all([
			record(annSlot, [entryFeeId], 15),
			record(annSlot, [entryFeeId], 15),
		])
		expect(both.map((r) => r.status).sort()).toEqual([204, 409])
		expect(await testDb().select().from(payment)).toHaveLength(1)
	})

	describe("with an unfinished online payment", () => {
		it("cancels it at Stripe, and leaves the rest of the group able to pay", async () => {
			t.stripe.retrievePaymentIntent.mockResolvedValue({ status: "requires_payment_method" })
			const open = await openPayment("pi_open", [annSlot, bobSlot])

			await record(annSlot, [entryFeeId, skinsId], 25).expect(204)

			expect(t.stripe.cancelPaymentIntent).toHaveBeenCalledWith("pi_open")
			const [left] = await testDb().select().from(payment).where(eq(payment.id, open))
			expect(left).toMatchObject({
				paymentCode: "pending",
				paymentKey: null,
				paymentAmount: "25.00",
				transactionFee: "1.03",
				confirmed: 0,
			})
			const fees = await testDb()
				.select()
				.from(registrationFee)
				.where(eq(registrationFee.paymentId, open))
			expect(fees.map((f) => f.registrationSlotId)).toEqual([bobSlot, bobSlot])
		})

		it("removes it when no one else is on it", async () => {
			const open = await openPayment("pending", [annSlot])
			await record(annSlot, [entryFeeId], 15).expect(204)
			expect(await testDb().select().from(payment).where(eq(payment.id, open))).toEqual([])
			expect(await states(ann)).toEqual(["paid", "none"])
			expect(t.stripe.cancelPaymentIntent).not.toHaveBeenCalled()
		})

		it("records nothing when it was just paid, or Stripe can't be reached", async () => {
			await openPayment("pi_open", [annSlot])
			t.stripe.retrievePaymentIntent.mockResolvedValue({ status: "succeeded" })
			await record(annSlot, [entryFeeId], 15).expect(409)
			t.stripe.retrievePaymentIntent.mockRejectedValue(new Error("offline"))
			await record(annSlot, [entryFeeId], 15).expect(502)
			expect(t.stripe.cancelPaymentIntent).not.toHaveBeenCalled()
			expect(await testDb().select().from(payment)).toHaveLength(1)
		})
	})

	it("leaves the online payment alone when it refuses the cash", async () => {
		t.stripe.retrievePaymentIntent.mockResolvedValue({ status: "requires_action" })
		await openPayment("pi_open", [annSlot])
		await record(annSlot, [entryFeeId], 10).expect(409)
		await hold("2030-01-01 00:00:00")
		await record(annSlot, [skinsId], 10).expect(409)
		expect(t.stripe.cancelPaymentIntent).not.toHaveBeenCalled()
		expect(await testDb().select().from(registrationFee)).toHaveLength(2)
	})

	describe("with a payment request", () => {
		it("refuses cash that leaves a required fee owed", async () => {
			await openPayment("Requested", [annSlot])
			await hold("2030-01-01 00:00:00")
			const res = await record(annSlot, [skinsId], 10).expect(409)
			expect((res.body as { message: string }).message).toContain("($15.00)")
			expect(await statusOf(annSlot)).toBe("P")
			expect(await states(ann)).toEqual(["owed", "owed"])

			await record(annSlot, [entryFeeId, skinsId], 25).expect(204)
			expect(await statusOf(annSlot)).toBe("R")
			expect((await playerOf(ann)).cash).toEqual([
				expect.objectContaining({ amount: 25, requiredAmount: 15 }),
			])
		})

		it("takes skins alone when the required fee is $0", async () => {
			await testDb().update(eventFee).set({ amount: "0.00" }).where(eq(eventFee.id, entryFeeId))
			await openPayment("Requested", [annSlot])
			await hold("2030-01-01 00:00:00")
			await record(annSlot, [skinsId], 10).expect(204)
			expect(await statusOf(annSlot)).toBe("R")
		})

		it("reserves the player who pays, and keeps their cash when the others' hold expires", async () => {
			await openPayment("Requested", [annSlot, bobSlot])
			await hold("2020-01-01 00:00:00")
			expect(await states(ann)).toEqual(["owed", "owed"])

			await record(annSlot, [entryFeeId], 15).expect(204)
			expect(await statusOf(annSlot)).toBe("R")
			expect(await statusOf(bobSlot)).toBe("P")

			await t.app.get(CleanupService).cleanUpExpired()
			expect(await statusOf(annSlot)).toBe("R")
			expect(await states(ann)).toEqual(["paid", "none"])
			expect(await testDb().select().from(payment)).toEqual([
				expect.objectContaining({ paymentCode: "Cash", confirmed: 1 }),
			])
			const [reg] = await testDb()
				.select()
				.from(registration)
				.where(eq(registration.id, registrationId))
			expect(reg).toMatchObject({ userId: ann.id, expires: null })
		})

		it("ends the hold once everyone has paid", async () => {
			await openPayment("Requested", [annSlot, bobSlot])
			await hold("2020-01-01 00:00:00")
			await record(annSlot, [entryFeeId], 15).expect(204)
			await record(bobSlot, [entryFeeId], 15).expect(204)
			const [reg] = await testDb()
				.select()
				.from(registration)
				.where(eq(registration.id, registrationId))
			expect(reg.expires).toBeNull()
			expect(await t.app.get(CleanupService).cleanUpExpired()).toBe(0)
		})
	})

	it("takes cash for players an admin added to pay later, whoever pays first", async () => {
		const admin = await createUser({ roles: ["event-admin"] })
		const [cal, dee] = [await createUser(), await createUser()]
		await testDb().update(event).set({ canChoose: 0 }).where(eq(event.id, eventId))
		await t
			.http(admin)
			.post(`/events/${eventId}/players`)
			.send({
				players: [cal, dee].map((u) => ({ playerId: u.playerId, feeIds: [skinsId] })),
				payment: "later",
			})
			.expect(201)
		expect(await states(cal)).toEqual(["owed", "owed"])

		await record((await playerOf(cal)).slotId!, [entryFeeId, skinsId], 25).expect(204)
		expect(await states(cal)).toEqual(["paid", "paid"])
		expect(await states(dee)).toEqual(["owed", "owed"])
		expect(await testDb().select().from(payment)).toEqual([
			expect.objectContaining({
				paymentCode: "Pay later",
				paymentAmount: "25.00",
				transactionFee: "0.00",
			}),
			expect.objectContaining({ paymentCode: "Cash", paymentAmount: "25.00" }),
		])

		await record((await playerOf(dee)).slotId!, [entryFeeId, skinsId], 25).expect(204)
		expect((await testDb().select().from(payment)).map((p) => p.paymentCode)).toEqual([
			"Cash",
			"Cash",
		])
	})

	it("leaves the rest owed when a player pays only some of what they settle later", async () => {
		const open = await openPayment("Pay later", [annSlot])
		await record(annSlot, [entryFeeId], 15).expect(204)
		expect(await states(ann)).toEqual(["paid", "owed"])
		const [left] = await testDb().select().from(payment).where(eq(payment.id, open))
		expect(left).toMatchObject({ paymentCode: "Pay later", paymentAmount: "10.00", confirmed: 0 })

		await record(annSlot, [skinsId], 10).expect(204)
		expect(await states(ann)).toEqual(["paid", "paid"])
		expect(await testDb().select().from(payment).where(eq(payment.id, open))).toHaveLength(0)
	})

	describe("greens and cart fees", () => {
		let greensId: number

		beforeEach(async () => {
			const [type] = await testDb()
				.insert(feeType)
				.values({ name: "Greens Fee", code: "G", payout: "Credit", restriction: "None" })
			const [greens] = await testDb().insert(eventFee).values({
				eventId,
				feeTypeId: type.insertId,
				amount: "24.00",
				isRequired: 0,
				displayOrder: 3,
			})
			greensId = greens.insertId
		})

		it("don't stop a held player from paying the rest in cash when required", async () => {
			await testDb().update(eventFee).set({ isRequired: 1 }).where(eq(eventFee.id, greensId))
			await hold("2030-01-01 00:00:00")
			await record(annSlot, [entryFeeId], 15).expect(204)
			expect(await statusOf(annSlot)).toBe("R")
		})

		it("show only once paid, and can't be paid here", async () => {
			expect((await playerOf(ann)).fees.map((f) => f.eventFeeId)).not.toContain(greensId)
			await record(annSlot, [greensId], 24).expect(400)

			const { feeId } = await payFee(eventId, ann, annSlot)
			await testDb()
				.update(registrationFee)
				.set({ eventFeeId: greensId })
				.where(eq(registrationFee.id, feeId))
			expect((await playerOf(ann)).fees).toContainEqual(
				expect.objectContaining({ eventFeeId: greensId, state: "paid" }),
			)
		})

		it("stay on an online payment when cash replaces the rest of it", async () => {
			const open = await openPayment("Requested", [annSlot])
			await testDb().insert(registrationFee).values({
				isPaid: 0,
				eventFeeId: greensId,
				paymentId: open,
				registrationSlotId: annSlot,
				amount: "24.00",
			})
			await record(annSlot, [entryFeeId], 15).expect(204)
			const [left] = await testDb().select().from(payment).where(eq(payment.id, open))
			expect(left).toMatchObject({ paymentCode: "Requested", paymentAmount: "24.00", confirmed: 0 })
		})
	})

	describe("team skins", () => {
		beforeEach(async () => {
			await testDb().update(event).set({ teamSize: 2, skinsType: "T" }).where(eq(event.id, eventId))
		})
		const skinsOf = async (user: TestUser) =>
			(await playerOf(user)).fees.find((f) => f.eventFeeId === skinsId)!

		it("are paid for the team once one player pays, and can't be paid twice", async () => {
			const annName = `${ann.firstName} ${ann.lastName}`
			const bobName = `${bob.firstName} ${bob.lastName}`
			expect(await skinsOf(bob)).toMatchObject({ state: "none", teammates: [annName] })

			await record(annSlot, [skinsId], 10).expect(204)

			expect(await skinsOf(ann)).toMatchObject({
				state: "paid",
				paidBy: null,
				teammates: [bobName],
			})
			expect(await skinsOf(bob)).toMatchObject({ state: "paid", paidBy: annName })
			await record(bobSlot, [skinsId], 10).expect(409)
			// The entry fee is each player's own.
			expect((await playerOf(bob)).fees[0].state).toBe("owed")
			await record(bobSlot, [entryFeeId], 15).expect(204)
		})

		it("are waived for the team when waived for one player", async () => {
			const open = await openPayment("Waived", [annSlot])
			await testDb().update(payment).set({ confirmed: 1 }).where(eq(payment.id, open))
			expect(await skinsOf(bob)).toMatchObject({ state: "waived" })
			await record(bobSlot, [skinsId], 10).expect(409)
		})

		it("record once when both teammates pay at the same time", async () => {
			const both = await Promise.all([
				record(annSlot, [skinsId], 10),
				record(bobSlot, [skinsId], 10),
			])
			expect(both.map((r) => r.status).sort()).toEqual([204, 409])
		})

		it("aren't owed by a held player when required and a teammate paid", async () => {
			await testDb().update(eventFee).set({ isRequired: 1 }).where(eq(eventFee.id, skinsId))
			await record(annSlot, [skinsId], 10).expect(204)
			await testDb()
				.update(registrationSlot)
				.set({ status: "P" })
				.where(eq(registrationSlot.id, bobSlot))
			await record(bobSlot, [entryFeeId], 15).expect(204)
			expect(await statusOf(bobSlot)).toBe("R")
		})

		it("replace a teammate's unfinished online payment of them, and only that", async () => {
			t.stripe.retrievePaymentIntent.mockResolvedValue({ status: "requires_payment_method" })
			const open = await openPayment("pi_open", [bobSlot])
			await record(annSlot, [skinsId], 10).expect(204)

			expect(t.stripe.cancelPaymentIntent).toHaveBeenCalledWith("pi_open")
			const left = await testDb()
				.select()
				.from(registrationFee)
				.where(eq(registrationFee.paymentId, open))
			expect(left.map((f) => f.eventFeeId)).toEqual([entryFeeId])
		})

		it("open again for the team when undone", async () => {
			await record(annSlot, [skinsId], 10).expect(204)
			const { cash } = await playerOf(ann)
			await t.http(starter).delete(`/check-in/${eventId}/cash/${cash[0].paymentId}`).expect(204)
			expect((await skinsOf(bob)).state).toBe("none")
		})
	})

	it("undoes cash recorded here, and no other payment", async () => {
		await record(annSlot, [entryFeeId], 15).expect(204)
		const { cash } = await playerOf(ann)
		expect(cash).toEqual([expect.objectContaining({ amount: 15 })])
		const undo = (id: number) => t.http(starter).delete(`/check-in/${eventId}/cash/${id}`)

		await undo(cash[0].paymentId).expect(204)
		expect(await states(ann)).toEqual(["owed", "none"])
		await undo(cash[0].paymentId).expect(404)

		const online = await payFee(eventId, bob, bobSlot)
		await undo(online.paymentId).expect(404)
		const inspector = await payFee(eventId, ann, annSlot, { code: "Cash" })
		await undo(inspector.paymentId).expect(404)
	})

	it("undo waits for the registration, as recording does, so the two can't deadlock", async () => {
		await record(annSlot, [entryFeeId], 15).expect(204)
		const { cash } = await playerOf(ann)
		const undo = jest.fn()
		let undone: Promise<unknown> = Promise.resolve()
		await testDb().transaction(async (tx) => {
			const own = eq(registration.id, registrationId)
			await tx.select().from(registration).where(own).for("update")
			undone = t
				.http(starter)
				.delete(`/check-in/${eventId}/cash/${cash[0].paymentId}`)
				.expect(204)
				.then(undo)
			await new Promise((resolve) => setTimeout(resolve, 300))
			// The undo holds no fee yet, so this doesn't wait for it.
			await tx.select().from(registrationFee).for("update", { noWait: true })
			expect(undo).not.toHaveBeenCalled()
		})
		await undone
		expect(await testDb().select().from(payment)).toEqual([])
	})
})
