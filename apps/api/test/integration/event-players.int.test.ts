import { eq, inArray } from "drizzle-orm"
import Stripe from "stripe"

import {
	EventTypeChoices,
	RegistrationStatusChoices,
	type EventGroup,
	type EventPlayerRow,
	type Page,
} from "@repo/domain/types"

import {
	adminAuditEntry,
	course,
	eventCourses,
	eventFee,
	eventSession,
	eventSessionFee,
	feeType,
	payment,
	hole,
	player,
	refund,
	registration,
	registrationChangeLog,
	registrationFee,
	registrationSlot,
} from "../../src/database"
import { InspectorRepository } from "../../src/registration/inspector/inspector.repository"
import { StripeWebhookService } from "../../src/stripe"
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
	type TestUser,
} from "./support/factories"

describe("Event player management (admin)", () => {
	let t: TestApp
	let admin: TestUser

	beforeAll(async () => {
		t = await createTestApp()
	})

	beforeEach(async () => {
		await resetDb()
		jest.clearAllMocks()
		admin = await createUser({ roles: ["event-admin"] })
	})

	afterAll(async () => {
		await t.close()
		await closeTestDb()
	})

	const db = () => testDb()
	const slot = async (id: number) =>
		(await db().select().from(registrationSlot).where(eq(registrationSlot.id, id)))[0]
	const fee = async (id: number) =>
		(await db().select().from(registrationFee).where(eq(registrationFee.id, id)))[0]
	const audits = () => db().select().from(adminAuditEntry).orderBy(adminAuditEntry.id)
	const changes = () => db().select().from(registrationChangeLog).orderBy(registrationChangeLog.id)

	/** An event with a group of two at hole 1, order 0, and four open slots at order 1. */
	async function teesheet() {
		const evt = await createEvent()
		const h = await holeOf(evt.courseId)
		const [me, partner] = [await createUser(), await createUser()]
		const reg = await createRegistration(evt.id, [me, partner])
		await placeGroup(reg.id, evt.courseId, h.id, 0)
		const open = await createStart(evt.id, h.id, 1, 4)
		return { evt, hole: h, me, partner, reg, open }
	}

	describe("GET /events/:eventId/players", () => {
		it("pages the event's players by name, and filters them", async () => {
			const evt = await createEvent()
			const players = [await createUser(), await createUser(), await createUser()]
			await createRegistration(evt.id, players)

			const res = await t.http(admin).get(`/events/${evt.id}/players?pageSize=25`)
			expect(res.status).toBe(200)
			const page = res.body as Page<EventPlayerRow>
			expect(page.total).toBe(3)
			expect(page.items.map((p) => p.playerName)).toEqual(
				players.map((p) => `${p.firstName} ${p.lastName}`),
			)

			const filtered = await t
				.http(admin)
				.get(`/events/${evt.id}/players?q=${encodeURIComponent(players[1].lastName)}`)
			expect((filtered.body as Page<EventPlayerRow>).items).toHaveLength(1)
		})

		it("refuses a page size that is not offered", async () => {
			const evt = await createEvent()
			const res = await t.http(admin).get(`/events/${evt.id}/players?pageSize=7`)
			expect(res.status).toBe(400)
		})

		it("is for event admins only, not members or staff without a role", async () => {
			const evt = await createEvent()
			for (const user of [await createUser(), await createUser({ staff: true })]) {
				const res = await t.http(user).get(`/events/${evt.id}/players`)
				expect(res.status).toBe(403)
			}
		})
	})

	describe("GET /events/:eventId/groups/:registrationId", () => {
		it("shows the group's players and fees, marking Stripe fees refundable", async () => {
			const { evt, me, partner, reg } = await teesheet()
			await payFee(evt.id, me, reg.slotIds[0])
			await payFee(evt.id, partner, reg.slotIds[1], { code: "Cash" })

			const res = await t.http(admin).get(`/events/${evt.id}/groups/${reg.id}`)

			expect(res.status).toBe(200)
			const group = res.body as EventGroup
			expect(group.slots.map((s) => s.fees.map((f) => f.refundable))).toEqual([[true], [false]])
		})

		it("is a 404 for another event's group", async () => {
			const { reg } = await teesheet()
			const other = await createEvent()
			const res = await t.http(admin).get(`/events/${other.id}/groups/${reg.id}`)
			expect(res.status).toBe(404)
		})
	})

	describe("POST /events/:eventId/players", () => {
		const players = (users: TestUser[], feeIds: number[] = []) =>
			users.map((u) => ({ playerId: u.playerId, feeIds }))
		const slotsOf = (registrationId: number) =>
			db()
				.select()
				.from(registrationSlot)
				.where(eq(registrationSlot.registrationId, registrationId))
		const paymentOf = async (id: number) =>
			(await db().select().from(payment).where(eq(payment.id, id)))[0]

		it("adds players to an open start with payment waived: the slots are Reserved", async () => {
			const { evt, hole: h, open } = await teesheet()
			const [a, b] = [await createUser(), await createUser()]

			const res = await t
				.http(admin)
				.post(`/events/${evt.id}/players`)
				.send({
					players: players([a, b]),
					start: { holeId: h.id, startingOrder: 1 },
					payment: "waived",
					notes: "Guests of the pro",
				})

			expect(res.status).toBe(201)
			const { registrationId, paymentId } = res.body as {
				registrationId: number
				paymentId: number
			}
			const slots = await slotsOf(registrationId)
			expect(slots.map((s) => [s.id, s.playerId, s.status])).toEqual([
				[open[0], a.playerId, RegistrationStatusChoices.RESERVED],
				[open[1], b.playerId, RegistrationStatusChoices.RESERVED],
			])
			const [reg] = await db()
				.select()
				.from(registration)
				.where(eq(registration.id, registrationId))
			expect(reg).toMatchObject({
				courseId: evt.courseId,
				userId: a.id,
				expires: null,
				notes: "Guests of the pro",
				signedUpBy: `${admin.firstName} ${admin.lastName}`,
			})
			expect(await paymentOf(paymentId)).toMatchObject({ paymentCode: "Waived", confirmed: 1 })
			// The required fee is charged even though none was chosen.
			const fees = await db()
				.select()
				.from(registrationFee)
				.where(eq(registrationFee.paymentId, paymentId))
			expect(fees.map((f) => [f.amount, f.isPaid])).toEqual([
				["15.00", 0],
				["15.00", 0],
			])
			expect((await audits())[0]).toMatchObject({ operation: "registration.players.add" })
			expect((await changes())[0]).toMatchObject({ action: "admin_create", isAdmin: 1 })
			expect(t.mail.sendAdminRegistrationNotification).toHaveBeenCalledWith(
				expect.objectContaining({ id: evt.id }),
				expect.objectContaining({ id: registrationId }),
				paymentId,
				a.email,
				"waived",
				[],
			)
		})

		it("holds the slots as Awaiting payment and requests payment, with an optional fee", async () => {
			const { evt, hole: h, open } = await teesheet()
			const [ft] = await db()
				.insert(feeType)
				.values({ name: "Skins", code: "S", payout: "Cash", restriction: "None" })
			const [skins] = await db().insert(eventFee).values({
				eventId: evt.id,
				feeTypeId: ft.insertId,
				amount: "10.00",
				isRequired: 0,
				displayOrder: 2,
			})
			const a = await createUser()

			const res = await t
				.http(admin)
				.post(`/events/${evt.id}/players`)
				.send({
					players: players([a], [skins.insertId]),
					start: { holeId: h.id, startingOrder: 1 },
					payment: "request",
					expiresHours: 48,
				})

			expect(res.status).toBe(201)
			const { registrationId, paymentId } = res.body as {
				registrationId: number
				paymentId: number
			}
			expect(await slot(open[0])).toMatchObject({
				playerId: a.playerId,
				status: RegistrationStatusChoices.AWAITING_PAYMENT,
			})
			const [reg] = await db()
				.select()
				.from(registration)
				.where(eq(registration.id, registrationId))
			expect(reg.expires).not.toBeNull()
			const p = await paymentOf(paymentId)
			expect(p).toMatchObject({ paymentCode: "Requested", confirmed: 0 })
			expect(Number(p.paymentAmount)).toBeGreaterThan(25)
		})

		it("records fees already paid outside the site, with how, reserving the slots", async () => {
			const evt = await createEvent({ canChoose: 0 })
			const a = await createUser()
			const add = (body: object) =>
				t
					.http(admin)
					.post(`/events/${evt.id}/players`)
					.send({ players: players([a]), payment: "paid", ...body })

			expect((await add({})).status).toBe(400)
			expect(await db().select().from(payment)).toHaveLength(0)

			const res = await add({ paidBy: "Check" })
			expect(res.status).toBe(201)
			const { registrationId, paymentId } = res.body as {
				registrationId: number
				paymentId: number
			}
			expect((await slotsOf(registrationId))[0]).toMatchObject({
				status: RegistrationStatusChoices.RESERVED,
			})
			const p = await paymentOf(paymentId)
			expect(p).toMatchObject({
				paymentCode: "Check",
				confirmed: 1,
				paymentAmount: "15.00",
				transactionFee: "0.00",
			})
			expect(p.confirmDate).not.toBeNull()
			const [fee] = await db().select().from(registrationFee)
			expect(fee).toMatchObject({ amount: "15.00", isPaid: 1 })
		})

		it("reserves the slots and leaves the fees owed when they are settled later", async () => {
			const evt = await createEvent({ canChoose: 0 })
			const a = await createUser()

			const res = await t
				.http(admin)
				.post(`/events/${evt.id}/players`)
				.send({ players: players([a]), payment: "later" })

			expect(res.status).toBe(201)
			const { registrationId, paymentId } = res.body as {
				registrationId: number
				paymentId: number
			}
			expect((await slotsOf(registrationId))[0]).toMatchObject({
				status: RegistrationStatusChoices.RESERVED,
			})
			const [reg] = await db()
				.select()
				.from(registration)
				.where(eq(registration.id, registrationId))
			expect(reg.expires).toBeNull()
			expect(await paymentOf(paymentId)).toMatchObject({
				paymentCode: "Pay later",
				confirmed: 0,
				paymentAmount: "15.00",
				transactionFee: "0.00",
			})
			const group = await t.http(admin).get(`/events/${evt.id}/groups/${registrationId}`)
			expect((group.body as EventGroup).slots[0].fees[0]).toMatchObject({
				isPaid: false,
				isWaived: false,
			})
		})

		it("creates the slots where players don't choose: Pending when payment is requested", async () => {
			const evt = await createEvent({ canChoose: 0 })
			const a = await createUser()

			const res = await t
				.http(admin)
				.post(`/events/${evt.id}/players`)
				.send({ players: players([a]), payment: "request" })

			expect(res.status).toBe(201)
			const [created] = await slotsOf((res.body as { registrationId: number }).registrationId)
			expect(created).toMatchObject({
				playerId: a.playerId,
				status: RegistrationStatusChoices.PENDING,
			})
		})

		it("makes players added to the season registration members", async () => {
			const evt = await createEvent({
				canChoose: 0,
				eventType: EventTypeChoices.SEASON_REGISTRATION,
			})
			const a = await createUser()
			await db().update(player).set({ isMember: 0 }).where(eq(player.id, a.playerId))

			await t
				.http(admin)
				.post(`/events/${evt.id}/players`)
				.send({ players: players([a]), payment: "waived" })

			const [row] = await db().select().from(player).where(eq(player.id, a.playerId))
			expect(row).toMatchObject({ isMember: 1, lastSeason: 2027 })
		})

		it("charges team skins once per team", async () => {
			const evt = await createEvent({ canChoose: 0, teamSize: 2, skinsType: "T" })
			const [ft] = await db()
				.insert(feeType)
				.values({ name: "Skins", code: "S", payout: "Cash", restriction: "None" })
			await db().insert(eventFee).values({
				eventId: evt.id,
				feeTypeId: ft.insertId,
				amount: "10.00",
				isRequired: 1,
				displayOrder: 2,
			})
			const users = [await createUser(), await createUser(), await createUser()]

			const res = await t
				.http(admin)
				.post(`/events/${evt.id}/players`)
				.send({ players: players(users), payment: "paid", paidBy: "Cash" })

			expect(res.status).toBe(201)
			const { registrationId, paymentId } = res.body as {
				registrationId: number
				paymentId: number
			}
			// Three entry fees, and skins for the pair and for the third player.
			expect((await paymentOf(paymentId)).paymentAmount).toBe("65.00")
			const group = await t.http(admin).get(`/events/${evt.id}/groups/${registrationId}`)
			expect((group.body as EventGroup).slots.map((s) => s.fees.length)).toEqual([2, 1, 2])
		})

		it("charges the session's amount, and refuses another event's session", async () => {
			const evt = await createEvent({ canChoose: 0 })
			const [fee] = await db().select().from(eventFee).where(eq(eventFee.eventId, evt.id))
			const [session] = await db()
				.insert(eventSession)
				.values({ eventId: evt.id, name: "Morning", registrationLimit: 10, displayOrder: 1 })
			await db()
				.insert(eventSessionFee)
				.values({ sessionId: session.insertId, eventFeeId: fee.id, amount: "20.00" })
			const a = await createUser()
			const add = (eventId: number) =>
				t
					.http(admin)
					.post(`/events/${eventId}/players`)
					.send({ players: players([a]), sessionId: session.insertId, payment: "later" })

			expect((await add((await createEvent({ canChoose: 0 })).id)).status).toBe(400)
			const res = await add(evt.id)
			expect(res.status).toBe(201)
			const { paymentId } = res.body as { paymentId: number }
			expect((await paymentOf(paymentId)).paymentAmount).toBe("20.00")
		})

		it("welcomes a returning member who already paid as returning", async () => {
			const evt = await createEvent({
				canChoose: 0,
				eventType: EventTypeChoices.SEASON_REGISTRATION,
			})
			const [a, b] = [await createUser(), await createUser()]
			await db().update(player).set({ lastSeason: 2026 }).where(eq(player.id, a.playerId))

			await t
				.http(admin)
				.post(`/events/${evt.id}/players`)
				.send({ players: players([a, b]), payment: "paid", paidBy: "Cash" })

			const [row] = await db().select().from(player).where(eq(player.id, a.playerId))
			expect(row).toMatchObject({ isMember: 1, lastSeason: 2027 })
			expect(t.mail.sendAdminRegistrationNotification).toHaveBeenCalledWith(
				expect.anything(),
				expect.anything(),
				expect.any(Number),
				a.email,
				"paid",
				[a.playerId],
			)
		})

		it("makes players members only once a requested season payment is paid", async () => {
			const evt = await createEvent({
				canChoose: 0,
				eventType: EventTypeChoices.SEASON_REGISTRATION,
			})
			const [a, b] = [await createUser(), await createUser()]
			const ids = [a.playerId, b.playerId]
			await db()
				.update(player)
				.set({ isMember: 0, lastSeason: 2026 })
				.where(inArray(player.id, ids))
			const memberships = async () =>
				(await db().select().from(player).where(inArray(player.id, ids))).map((p) => [
					p.isMember,
					p.lastSeason,
				])

			const res = await t
				.http(admin)
				.post(`/events/${evt.id}/players`)
				.send({ players: players([a, b]), payment: "request" })

			const { registrationId, paymentId } = res.body as {
				registrationId: number
				paymentId: number
			}
			expect(await memberships()).toEqual([
				[0, 2026],
				[0, 2026],
			])

			// As the payment page does when the player starts to pay.
			await db().update(payment).set({ paymentCode: "pi_1" }).where(eq(payment.id, paymentId))
			await db()
				.update(registrationSlot)
				.set({ status: RegistrationStatusChoices.AWAITING_PAYMENT })
				.where(eq(registrationSlot.registrationId, registrationId))
			await t.app.get(StripeWebhookService).handlePaymentIntentSucceeded({
				id: "pi_1",
				metadata: { registrationId: String(registrationId) },
			} as unknown as Stripe.PaymentIntent)

			expect(await memberships()).toEqual([
				[1, 2027],
				[1, 2027],
			])
		})

		it("refuses a player already registered, or a start without room, writing nothing", async () => {
			const { evt, me, hole: h } = await teesheet()
			const others = [
				await createUser(),
				await createUser(),
				await createUser(),
				await createUser(),
			]

			const registered = await t
				.http(admin)
				.post(`/events/${evt.id}/players`)
				.send({
					players: players([me]),
					start: { holeId: h.id, startingOrder: 1 },
					payment: "waived",
				})
			expect(registered.status).toBe(409)

			const tooMany = await t
				.http(admin)
				.post(`/events/${evt.id}/players`)
				.send({
					players: players([...others, await createUser()]),
					start: { holeId: h.id, startingOrder: 1 },
					payment: "waived",
				})
			expect(tooMany.status).toBe(409)
			expect(await audits()).toHaveLength(0)
			expect(await db().select().from(payment)).toHaveLength(0)
		})

		it("asks for a start where players choose one", async () => {
			const { evt } = await teesheet()
			const res = await t
				.http(admin)
				.post(`/events/${evt.id}/players`)
				.send({ players: players([await createUser()]), payment: "waived" })
			expect(res.status).toBe(400)
		})
	})

	describe("previews", () => {
		it("previews a drop's refunds and the paid fees it won't refund, changing nothing", async () => {
			const { evt, me, partner, reg } = await teesheet()
			const stripeFee = await payFee(evt.id, partner, reg.slotIds[1])
			const cash = await payFee(evt.id, me, reg.slotIds[0], { code: "Cash" })

			const res = await t
				.http(admin)
				.post(`/events/${evt.id}/groups/${reg.id}/drop/preview`)
				.send({ slotIds: reg.slotIds, refundFeeIds: [stripeFee.feeId] })

			expect(res.status).toBe(200)
			expect(res.body).toMatchObject({
				registrationId: reg.id,
				slotsBecome: "available",
				endsMembership: false,
				refunds: [{ feeId: stripeFee.feeId, amount: 15 }],
				refundTotal: 15,
				notRefunded: [{ feeId: cash.feeId }],
			})
			expect(t.stripe.createRefund).not.toHaveBeenCalled()
			expect(await slot(reg.slotIds[1])).toMatchObject({ playerId: partner.playerId })
			expect(await audits()).toHaveLength(0)
		})

		it("refuses a move preview to a start without room", async () => {
			const { evt, reg, hole: h } = await teesheet()

			const res = await t
				.http(admin)
				.post(`/events/${evt.id}/groups/${reg.id}/move/preview`)
				.send({ slotIds: reg.slotIds, holeId: h.id, startingOrder: 7 })

			expect(res.status).toBe(409)
		})

		it("previews a move, a replace, and a swap", async () => {
			const { evt, me, partner, reg, hole: h } = await teesheet()
			const sub = await createUser()
			const other = await createUser()
			const theirs = await createRegistration(evt.id, [other])

			const move = await t
				.http(admin)
				.post(`/events/${evt.id}/groups/${reg.id}/move/preview`)
				.send({ slotIds: reg.slotIds, holeId: h.id, startingOrder: 1 })
			expect(move.status).toBe(200)
			expect(move.body).toMatchObject({
				newGroup: false,
				players: [`${me.firstName} ${me.lastName}`, `${partner.firstName} ${partner.lastName}`],
			})

			const replace = await t
				.http(admin)
				.post(`/events/${evt.id}/groups/${reg.id}/replace/preview`)
				.send({ slotId: reg.slotIds[1], playerId: sub.playerId })
			expect(replace.body).toMatchObject({ to: `${sub.firstName} ${sub.lastName}` })

			const taken = await t
				.http(admin)
				.post(`/events/${evt.id}/groups/${reg.id}/replace/preview`)
				.send({ slotId: reg.slotIds[1], playerId: other.playerId })
			expect(taken.status).toBe(409)

			const swap = await t
				.http(admin)
				.post(`/events/${evt.id}/swap/preview`)
				.send({ slotAId: reg.slotIds[0], slotBId: theirs.slotIds[0] })
			expect(swap.status).toBe(200)
			expect(swap.body).toMatchObject({ playerA: { name: `${me.firstName} ${me.lastName}` } })
			expect(await audits()).toHaveLength(0)
		})
	})

	describe("POST .../drop", () => {
		it("frees the slot, refunds the chosen Stripe fee, and records the drop", async () => {
			const { evt, partner, reg } = await teesheet()
			const paid = await payFee(evt.id, partner, reg.slotIds[1])
			t.stripe.createRefund.mockResolvedValue("re_1")

			const res = await t
				.http(admin)
				.post(`/events/${evt.id}/groups/${reg.id}/drop`)
				.send({ slotIds: [reg.slotIds[1]], refundFeeIds: [paid.feeId] })

			expect(res.status).toBe(201)
			expect(res.body).toEqual({
				droppedCount: 1,
				refunds: [{ paymentId: paid.paymentId, amount: 15 }],
			})
			expect(await slot(reg.slotIds[1])).toMatchObject({
				status: RegistrationStatusChoices.AVAILABLE,
				playerId: null,
				registrationId: null,
			})
			expect(await fee(paid.feeId)).toMatchObject({ registrationSlotId: null, isPaid: 0 })
			const [r] = await db().select().from(refund)
			expect(t.stripe.createRefund).toHaveBeenCalledWith(expect.any(String), 15, `refund-${r.id}`, {
				refundId: String(r.id),
			})
			expect((await audits())[0]).toMatchObject({
				operation: "registration.players.drop",
				entityId: reg.id,
				actorId: admin.id,
			})
			expect((await changes())[0]).toMatchObject({ action: "drop", isAdmin: 1, actorId: admin.id })
		})

		describe("a player held for payment", () => {
			/** Two players an admin added with a payment request. */
			async function requested(evt: { id: number }, start?: object) {
				const users = [await createUser(), await createUser()]
				const res = await t
					.http(admin)
					.post(`/events/${evt.id}/players`)
					.send({
						players: users.map((u) => ({ playerId: u.playerId, feeIds: [] })),
						payment: "request",
						...(start ? { start } : {}),
					})
				expect(res.status).toBe(201)
				const { registrationId, paymentId } = res.body as {
					registrationId: number
					paymentId: number
				}
				const slots = await db()
					.select()
					.from(registrationSlot)
					.where(eq(registrationSlot.registrationId, registrationId))
				const drop = (slotIds: number[], path = "drop") =>
					t
						.http(admin)
						.post(`/events/${evt.id}/groups/${registrationId}/${path}`)
						.send({ slotIds, refundFeeIds: [] })
				return { users, registrationId, paymentId, slotIds: slots.map((s) => s.id), drop }
			}
			const paymentOf = async (id: number) =>
				(await db().select().from(payment).where(eq(payment.id, id)))[0]
			const expiresOf = async (id: number) =>
				(await db().select().from(registration).where(eq(registration.id, id)))[0].expires

			it("takes their fees off the request, which the others can still pay", async () => {
				const { evt, hole: h } = await teesheet()
				const { registrationId, paymentId, slotIds, drop } = await requested(evt, {
					holeId: h.id,
					startingOrder: 1,
				})

				const plan = await drop([slotIds[0]], "drop/preview")
				expect(plan.body).toMatchObject({ refundTotal: 0, withdrawn: [{ amount: 15 }] })
				expect(await slot(slotIds[0])).toMatchObject({ status: "X" })

				expect((await drop([slotIds[0]])).status).toBe(201)
				expect(await slot(slotIds[0])).toMatchObject({ status: "A", playerId: null })
				expect(await slot(slotIds[1])).toMatchObject({ status: "X" })
				expect(await paymentOf(paymentId)).toMatchObject({
					paymentCode: "Requested",
					paymentAmount: "15.00",
				})
				expect(await expiresOf(registrationId)).not.toBeNull()

				expect((await drop([slotIds[1]])).status).toBe(201)
				expect(await paymentOf(paymentId)).toBeUndefined()
				expect(await db().select().from(registrationFee)).toHaveLength(0)
				expect(await expiresOf(registrationId)).toBeNull()
			})

			it("cancels a payment they started online, and drops nobody when it was paid", async () => {
				const evt = await createEvent({ canChoose: 0 })
				const { paymentId, slotIds, drop } = await requested(evt)
				await db().update(payment).set({ paymentCode: "pi_1" }).where(eq(payment.id, paymentId))

				t.stripe.retrievePaymentIntent.mockResolvedValue({ status: "succeeded" })
				expect((await drop([slotIds[0]])).status).toBe(409)
				t.stripe.retrievePaymentIntent.mockRejectedValue(new Error("offline"))
				expect((await drop([slotIds[0]])).status).toBe(502)
				expect(await slot(slotIds[0])).toMatchObject({ status: "P" })
				expect(t.stripe.cancelPaymentIntent).not.toHaveBeenCalled()

				t.stripe.retrievePaymentIntent.mockResolvedValue({ status: "requires_payment_method" })
				expect((await drop([slotIds[0]])).status).toBe(201)
				expect(t.stripe.cancelPaymentIntent).toHaveBeenCalledWith("pi_1")
				expect(await slot(slotIds[0])).toBeUndefined()
				// The payment link works again for the player who is left.
				expect(await paymentOf(paymentId)).toMatchObject({ paymentCode: "Requested" })
			})

			it("passes the request on when the player asked to pay is dropped", async () => {
				const evt = await createEvent({ canChoose: 0 })
				const { users, registrationId, paymentId, slotIds, drop } = await requested(evt)
				const link = `/payments/${paymentId}/admin-payment/${registrationId}`
				await t.http(users[1]).get(link).expect(403)
				t.mail.sendAdminRegistrationNotification.mockClear()

				expect((await drop([slotIds[0]])).status).toBe(201)

				await t.http(users[1]).get(link).expect(200)
				expect(t.mail.sendAdminRegistrationNotification).toHaveBeenCalledTimes(1)
				expect(t.mail.sendAdminRegistrationNotification).toHaveBeenCalledWith(
					expect.anything(),
					expect.objectContaining({ id: registrationId, slots: [expect.anything()] }),
					paymentId,
					users[1].email,
					"request",
					[],
				)
			})

			it("keeps the request as it is when another player is dropped", async () => {
				const evt = await createEvent({ canChoose: 0 })
				const { users, registrationId, paymentId, slotIds, drop } = await requested(evt)
				t.mail.sendAdminRegistrationNotification.mockClear()

				expect((await drop([slotIds[1]])).status).toBe(201)

				await t
					.http(users[0])
					.get(`/payments/${paymentId}/admin-payment/${registrationId}`)
					.expect(200)
				expect(t.mail.sendAdminRegistrationNotification).not.toHaveBeenCalled()
			})

			/** An event for pairs whose only fee is a required team skins fee. */
			async function teamSkins() {
				const evt = await createEvent({ canChoose: 0, teamSize: 2, skinsType: "T" })
				const [ft] = await db()
					.insert(feeType)
					.values({ name: "Skins", code: "S", payout: "Cash", restriction: "None" })
				await db()
					.update(eventFee)
					.set({ feeTypeId: ft.insertId })
					.where(eq(eventFee.eventId, evt.id))
				return evt
			}

			it.each([0, 1])("leaves a team fee with the teammate (dropping player %i)", async (i) => {
				const evt = await teamSkins()
				const { users, registrationId, paymentId, slotIds, drop } = await requested(evt)

				const plan = await drop([slotIds[i]], "drop/preview")
				expect(plan.body).toMatchObject({ withdrawn: [] })
				expect((await drop([slotIds[i]])).status).toBe(201)

				expect(await db().select().from(registrationFee)).toEqual([
					expect.objectContaining({ registrationSlotId: slotIds[1 - i], paymentId, isPaid: 0 }),
				])
				expect(await paymentOf(paymentId)).toMatchObject({ paymentAmount: "15.00" })
				await t
					.http(users[1 - i])
					.get(`/payments/${paymentId}/admin-payment/${registrationId}`)
					.expect(200)

				expect((await drop([slotIds[1 - i]])).status).toBe(201)
				expect(await paymentOf(paymentId)).toBeUndefined()
			})

			describe("while a payment is being made", () => {
				const checkout = (u: TestUser, eventId: number, registrationId: number, id: number) =>
					t.http(u).post(`/payments/${id}/payment-intent`).send({ eventId, registrationId })

				it.each([1, 2])("refuses a checkout begun before %i were dropped", async (count) => {
					const evt = await createEvent({ canChoose: 0 })
					const { users, registrationId, paymentId, slotIds, drop } = await requested(evt)
					t.stripe.createPaymentIntent.mockImplementationOnce(async () => {
						// The second player, so that the payer stays when one is dropped.
						expect((await drop(slotIds.slice(-count))).status).toBe(201)
						return { id: "pi_old", client_secret: "secret" }
					})

					const res = await checkout(users[0], evt.id, registrationId, paymentId)

					expect(res.status).toBe(409)
					expect(t.stripe.cancelPaymentIntent).toHaveBeenCalledWith("pi_old")
					if (count === 2) {
						expect(await paymentOf(paymentId)).toBeUndefined()
						return
					}
					expect(await paymentOf(paymentId)).toMatchObject({
						paymentCode: "Requested",
						paymentAmount: "15.00",
					})
					t.stripe.createPaymentIntent.mockResolvedValueOnce({ id: "pi_new", client_secret: "s" })
					expect((await checkout(users[0], evt.id, registrationId, paymentId)).status).toBe(201)
					expect(t.stripe.createPaymentIntent).toHaveBeenLastCalledWith(
						1574,
						expect.anything(),
						expect.anything(),
						undefined,
						users[0].email,
					)
					expect(await paymentOf(paymentId)).toMatchObject({ paymentCode: "pi_new" })
				})

				it("drops nobody when the payment is confirmed during the drop", async () => {
					const evt = await createEvent({ canChoose: 0 })
					const { users, registrationId, paymentId, slotIds, drop } = await requested(evt)
					t.stripe.createPaymentIntent.mockResolvedValueOnce({ id: "pi_1", client_secret: "s" })
					expect((await checkout(users[0], evt.id, registrationId, paymentId)).status).toBe(201)
					// Stripe's webhook, after the drop's checks but before it reads the open payments.
					const inspector = t.app.get(InspectorRepository, { strict: false })
					const read = inspector.findPaymentsOfSlot.bind(inspector)
					const spy = jest.spyOn(inspector, "findPaymentsOfSlot")
					spy.mockImplementationOnce(async (...args) => {
						await t.app.get(StripeWebhookService, { strict: false }).handlePaymentIntentSucceeded({
							id: "pi_1",
							metadata: { registrationId: String(registrationId) },
						} as unknown as Stripe.PaymentIntent)
						return read(...args)
					})

					const res = await drop([slotIds[0]])
					spy.mockRestore()

					expect(res.status).toBe(409)
					expect(await slot(slotIds[0])).toMatchObject({ status: "R" })
					expect(await paymentOf(paymentId)).toMatchObject({ confirmed: 1 })
				})
			})

			it("keeps a current member's membership when their new season isn't paid", async () => {
				const evt = await createEvent({
					canChoose: 0,
					eventType: EventTypeChoices.SEASON_REGISTRATION,
				})
				const { users, slotIds, drop } = await requested(evt)
				await db()
					.update(player)
					.set({ isMember: 1, lastSeason: 2026 })
					.where(eq(player.id, users[0].playerId))

				expect((await drop([slotIds[0]])).status).toBe(201)
				const [row] = await db().select().from(player).where(eq(player.id, users[0].playerId))
				expect(row).toMatchObject({ isMember: 1, lastSeason: 2026 })
			})

			it("refuses a member who is still signing up, or a member dropping them", async () => {
				const { evt, me, reg } = await teesheet()
				await db()
					.update(registrationSlot)
					.set({ status: "P" })
					.where(eq(registrationSlot.registrationId, reg.id))
				await db()
					.update(registration)
					.set({ expires: "2030-01-01 00:00:00" })
					.where(eq(registration.id, reg.id))
				const slotIds = [reg.slotIds[1]]

				const res = await t
					.http(admin)
					.post(`/events/${evt.id}/groups/${reg.id}/drop`)
					.send({ slotIds, refundFeeIds: [] })
				expect(res.status).toBe(409)
				const mine = await t.http(me).post(`/events/${evt.id}/my-group/drop`).send({ slotIds })
				expect(mine.status).toBeGreaterThanOrEqual(400)
				expect(await slot(slotIds[0])).toMatchObject({ status: "P" })
			})
		})

		it("takes off what a player was to settle later", async () => {
			const evt = await createEvent({ canChoose: 0 })
			const users = [await createUser(), await createUser()]
			const added = await t
				.http(admin)
				.post(`/events/${evt.id}/players`)
				.send({
					players: users.map((u) => ({ playerId: u.playerId, feeIds: [] })),
					payment: "later",
				})
			const { registrationId } = added.body as { registrationId: number }
			const slots = await db().select().from(registrationSlot)
			const drop = (id: number) =>
				t
					.http(admin)
					.post(`/events/${evt.id}/groups/${registrationId}/drop`)
					.send({ slotIds: [id], refundFeeIds: [] })

			expect((await drop(slots[0].id)).status).toBe(201)
			expect(await db().select().from(payment)).toEqual([
				expect.objectContaining({
					paymentCode: "Pay later",
					paymentAmount: "15.00",
					transactionFee: "0.00",
				}),
			])
			expect((await drop(slots[1].id)).status).toBe(201)
			expect(await db().select().from(payment)).toHaveLength(0)
			expect(await db().select().from(registrationFee)).toHaveLength(0)
		})

		it("removes the slot where players don't choose slots", async () => {
			const evt = await createEvent({ canChoose: 0 })
			const reg = await createRegistration(evt.id, [await createUser(), await createUser()])

			const res = await t
				.http(admin)
				.post(`/events/${evt.id}/groups/${reg.id}/drop`)
				.send({ slotIds: [reg.slotIds[1]] })

			expect(res.status).toBe(201)
			expect(await slot(reg.slotIds[1])).toBeUndefined()
		})

		it("takes membership away when dropping from the season registration", async () => {
			const evt = await createEvent({
				canChoose: 0,
				eventType: EventTypeChoices.SEASON_REGISTRATION,
			})
			const member = await createUser()
			const reg = await createRegistration(evt.id, [member])

			await t
				.http(admin)
				.post(`/events/${evt.id}/groups/${reg.id}/drop`)
				.send({ slotIds: [reg.slotIds[0]] })

			const [row] = await db().select().from(player).where(eq(player.id, member.playerId))
			expect(row.isMember).toBe(0)
		})

		it("puts last season back to the player's latest other season registration", async () => {
			const season = (year: number) =>
				createEvent({
					canChoose: 0,
					eventType: EventTypeChoices.SEASON_REGISTRATION,
					season: year,
					startDate: `${year}-04-01`,
				})
			const [returning, brandNew] = [await createUser(), await createUser()]
			await createRegistration((await season(2025)).id, [returning])
			await createRegistration((await season(2026)).id, [returning])
			// Another kind of event doesn't count.
			await createRegistration((await createEvent({ season: 2026 })).id, [brandNew])
			const evt = await season(2027)
			const reg = await createRegistration(evt.id, [returning, brandNew])
			const ids = [returning.playerId, brandNew.playerId]
			await db().update(player).set({ lastSeason: 2027 }).where(inArray(player.id, ids))

			const res = await t
				.http(admin)
				.post(`/events/${evt.id}/groups/${reg.id}/drop`)
				.send({ slotIds: reg.slotIds })

			expect(res.status).toBe(201)
			const rows = await db().select().from(player).where(inArray(player.id, ids))
			expect(rows.map((p) => [p.isMember, p.lastSeason])).toEqual([
				[0, 2026],
				[0, null],
			])
		})

		it("refuses to refund a fee not paid through Stripe, dropping nobody", async () => {
			const { evt, partner, reg } = await teesheet()
			const cash = await payFee(evt.id, partner, reg.slotIds[1], { code: "Cash" })

			const res = await t
				.http(admin)
				.post(`/events/${evt.id}/groups/${reg.id}/drop`)
				.send({ slotIds: [reg.slotIds[1]], refundFeeIds: [cash.feeId] })

			expect(res.status).toBe(400)
			expect(t.stripe.createRefund).not.toHaveBeenCalled()
			expect(await slot(reg.slotIds[1])).toMatchObject({ playerId: partner.playerId })
		})

		it("drops nobody when Stripe refuses the refund", async () => {
			const { evt, partner, reg } = await teesheet()
			const paid = await payFee(evt.id, partner, reg.slotIds[1])
			t.stripe.createRefund.mockRejectedValue(
				new Stripe.errors.StripeInvalidRequestError({
					type: "invalid_request_error",
					message: "Charge already refunded",
				}),
			)

			const res = await t
				.http(admin)
				.post(`/events/${evt.id}/groups/${reg.id}/drop`)
				.send({ slotIds: [reg.slotIds[1]], refundFeeIds: [paid.feeId] })

			expect(res.status).toBe(400)
			expect(await slot(reg.slotIds[1])).toMatchObject({ playerId: partner.playerId })
			expect(await fee(paid.feeId)).toMatchObject({ isPaid: 1 })
			expect(await changes()).toHaveLength(0)
		})

		it("drops nobody when a swap changes the player while the refund runs", async () => {
			const { evt, partner, reg } = await teesheet()
			const other = await createUser()
			const theirs = await createRegistration(evt.id, [other])
			const paid = await payFee(evt.id, partner, reg.slotIds[1])
			// The swap lands while Stripe is making the refund.
			t.stripe.createRefund.mockImplementation(async () => {
				await db()
					.update(registrationSlot)
					.set({ playerId: null })
					.where(eq(registrationSlot.id, theirs.slotIds[0]))
				await db()
					.update(registrationSlot)
					.set({ playerId: other.playerId })
					.where(eq(registrationSlot.id, reg.slotIds[1]))
				await db()
					.update(registrationSlot)
					.set({ playerId: partner.playerId })
					.where(eq(registrationSlot.id, theirs.slotIds[0]))
				await db()
					.update(registrationFee)
					.set({ registrationSlotId: theirs.slotIds[0] })
					.where(eq(registrationFee.id, paid.feeId))
				return "re_1"
			})

			const res = await t
				.http(admin)
				.post(`/events/${evt.id}/groups/${reg.id}/drop`)
				.send({ slotIds: [reg.slotIds[1]], refundFeeIds: [paid.feeId] })

			expect(res.status).toBe(409)
			expect((res.body as { message: string }).message).toContain("$15.00 was refunded")
			expect(await slot(reg.slotIds[1])).toMatchObject({
				playerId: other.playerId,
				status: RegistrationStatusChoices.RESERVED,
			})
			expect(await changes()).toHaveLength(0)
		})

		it("drops nobody when a replace changes the player while the refund runs", async () => {
			const { evt, partner, reg } = await teesheet()
			const sub = await createUser()
			const paid = await payFee(evt.id, partner, reg.slotIds[1])
			// The replace lands while Stripe is making the refund; the fee stays on the slot.
			t.stripe.createRefund.mockImplementation(async () => {
				await db()
					.update(registrationSlot)
					.set({ playerId: sub.playerId })
					.where(eq(registrationSlot.id, reg.slotIds[1]))
				return "re_1"
			})

			const res = await t
				.http(admin)
				.post(`/events/${evt.id}/groups/${reg.id}/drop`)
				.send({ slotIds: [reg.slotIds[1]], refundFeeIds: [paid.feeId] })

			expect(res.status).toBe(409)
			expect(await slot(reg.slotIds[1])).toMatchObject({ playerId: sub.playerId })
		})

		describe("when Stripe's webhooks arrive before the refund's code is saved", () => {
			/** A Stripe mock that delivers the refund's webhooks before returning, as Stripe can. */
			function webhooksFirst(...events: ("created" | "updated")[]) {
				const webhooks = t.app.get(StripeWebhookService)
				t.stripe.createRefund.mockImplementation(
					async (
						paymentIntentId: string,
						amount: number,
						_key: string,
						metadata: Record<string, string>,
					) => {
						const refund = {
							id: "re_race",
							payment_intent: paymentIntentId,
							amount: Math.round(amount * 100),
							metadata,
							status: "succeeded",
							reason: null,
						} as unknown as Stripe.Refund
						for (const e of events) {
							if (e === "created") await webhooks.handleRefundCreated(refund)
							else await webhooks.handleRefundUpdated(refund)
						}
						return "re_race"
					},
				)
			}

			it("records one refund when refund.created arrives first", async () => {
				const { evt, partner, reg } = await teesheet()
				const paid = await payFee(evt.id, partner, reg.slotIds[1])
				webhooksFirst("created")

				const res = await t
					.http(admin)
					.post(`/events/${evt.id}/groups/${reg.id}/drop`)
					.send({ slotIds: [reg.slotIds[1]], refundFeeIds: [paid.feeId] })

				expect(res.status).toBe(201)
				const refunds = await db().select().from(refund)
				expect(refunds).toHaveLength(1)
				expect(refunds[0]).toMatchObject({ refundCode: "re_race", issuerId: admin.id })
			})

			it("confirms the refund when refund.updated arrives first", async () => {
				const { evt, partner, reg } = await teesheet()
				const paid = await payFee(evt.id, partner, reg.slotIds[1])
				webhooksFirst("updated")

				const res = await t
					.http(admin)
					.post(`/events/${evt.id}/groups/${reg.id}/drop`)
					.send({ slotIds: [reg.slotIds[1]], refundFeeIds: [paid.feeId] })

				expect(res.status).toBe(201)
				const refunds = await db().select().from(refund)
				expect(refunds).toHaveLength(1)
				expect(refunds[0]).toMatchObject({ refundCode: "re_race", confirmed: 1 })
			})
		})

		it("drops a player whose Stripe fee is $0 without asking Stripe for a refund", async () => {
			const { evt, partner, reg } = await teesheet()
			const free = await payFee(evt.id, partner, reg.slotIds[1], { amount: "0.00" })

			const group = await t.http(admin).get(`/events/${evt.id}/groups/${reg.id}`)
			expect((group.body as EventGroup).slots[1].fees[0].refundable).toBe(false)

			const res = await t
				.http(admin)
				.post(`/events/${evt.id}/groups/${reg.id}/drop`)
				.send({ slotIds: [reg.slotIds[1]], refundFeeIds: [free.feeId] })

			expect(res.status).toBe(201)
			expect(t.stripe.createRefund).not.toHaveBeenCalled()
			expect(await slot(reg.slotIds[1])).toMatchObject({ playerId: null })
		})

		it("refuses a slot given twice", async () => {
			const { evt, reg } = await teesheet()

			const res = await t
				.http(admin)
				.post(`/events/${evt.id}/groups/${reg.id}/drop`)
				.send({ slotIds: [reg.slotIds[1], reg.slotIds[1]] })

			expect(res.status).toBe(400)
			expect(await slot(reg.slotIds[1])).toMatchObject({
				status: RegistrationStatusChoices.RESERVED,
			})
		})

		it("refuses a slot of another group", async () => {
			const { evt, reg } = await teesheet()
			const other = await createRegistration(evt.id, [await createUser()])

			const res = await t
				.http(admin)
				.post(`/events/${evt.id}/groups/${reg.id}/drop`)
				.send({ slotIds: [other.slotIds[0]] })

			expect(res.status).toBe(400)
		})
	})

	describe("POST .../move", () => {
		it("moves the group to an open start; fees go with the players", async () => {
			const { evt, me, partner, reg, open } = await teesheet()
			const paid = await payFee(evt.id, me, reg.slotIds[0])
			const h = await holeOf(evt.courseId)

			const res = await t
				.http(admin)
				.post(`/events/${evt.id}/groups/${reg.id}/move`)
				.send({ slotIds: reg.slotIds, holeId: h.id, startingOrder: 1 })

			expect(res.status).toBe(201)
			expect(res.body).toEqual({ movedCount: 2, registrationId: reg.id })
			expect(await slot(open[0])).toMatchObject({
				playerId: me.playerId,
				registrationId: reg.id,
				status: RegistrationStatusChoices.RESERVED,
			})
			expect(await slot(open[1])).toMatchObject({ playerId: partner.playerId })
			expect(await slot(reg.slotIds[0])).toMatchObject({
				playerId: null,
				status: RegistrationStatusChoices.AVAILABLE,
			})
			expect(await fee(paid.feeId)).toMatchObject({ registrationSlotId: open[0] })
			expect(t.mail.sendMoveNotification).toHaveBeenCalledTimes(1)
			expect((await audits())[0]).toMatchObject({ operation: "registration.players.move" })
			expect((await changes())[0]).toMatchObject({ action: "move" })
		})

		it("puts players moving to another course in a new group there", async () => {
			const { evt, me, reg } = await teesheet()
			const [c] = await db().insert(course).values({ name: "North", numberOfHoles: 9 })
			const [h] = await db().insert(hole).values({ courseId: c.insertId, holeNumber: 1, par: 4 })
			await db().insert(eventCourses).values({ eventId: evt.id, courseId: c.insertId })
			const open = await createStart(evt.id, h.insertId, 0, 4)

			const res = await t
				.http(admin)
				.post(`/events/${evt.id}/groups/${reg.id}/move`)
				.send({ slotIds: [reg.slotIds[0]], holeId: h.insertId, startingOrder: 0 })

			expect(res.status).toBe(201)
			const moved = res.body as { registrationId: number }
			expect(moved.registrationId).not.toBe(reg.id)
			const [created] = await db()
				.select()
				.from(registration)
				.where(eq(registration.id, moved.registrationId))
			expect(created).toMatchObject({ courseId: c.insertId, eventId: evt.id })
			expect(await slot(open[0])).toMatchObject({
				playerId: me.playerId,
				registrationId: moved.registrationId,
			})
		})

		it("lets only one of two moves to the same start have it", async () => {
			const evt = await createEvent()
			const h = await holeOf(evt.courseId)
			const a = await createRegistration(evt.id, [await createUser(), await createUser()])
			const b = await createRegistration(evt.id, [await createUser(), await createUser()])
			await placeGroup(a.id, evt.courseId, h.id, 0)
			await placeGroup(b.id, evt.courseId, h.id, 2)
			await createStart(evt.id, h.id, 1, 2)

			const results = await Promise.all(
				[a, b].map((g) =>
					t
						.http(admin)
						.post(`/events/${evt.id}/groups/${g.id}/move`)
						.send({ slotIds: g.slotIds, holeId: h.id, startingOrder: 1 }),
				),
			)

			expect(results.map((r) => r.status).sort()).toEqual([201, 409])
			const atStart = await db()
				.select()
				.from(registrationSlot)
				.where(eq(registrationSlot.startingOrder, 1))
			expect(atStart.every((s) => s.status === RegistrationStatusChoices.RESERVED)).toBe(true)
		})

		it("refuses a start without room", async () => {
			const { evt, reg, hole: h } = await teesheet()
			await db()
				.update(registrationSlot)
				.set({ status: RegistrationStatusChoices.UNAVAILABLE })
				.where(eq(registrationSlot.startingOrder, 1))

			const res = await t
				.http(admin)
				.post(`/events/${evt.id}/groups/${reg.id}/move`)
				.send({ slotIds: reg.slotIds, holeId: h.id, startingOrder: 1 })

			expect(res.status).toBe(409)
		})
	})

	describe("POST .../replace", () => {
		it("puts another player in the slot and tells them", async () => {
			const { evt, partner, reg } = await teesheet()
			const sub = await createUser()

			const res = await t
				.http(admin)
				.post(`/events/${evt.id}/groups/${reg.id}/replace`)
				.send({ slotId: reg.slotIds[1], playerId: sub.playerId })

			expect(res.status).toBe(201)
			expect(await slot(reg.slotIds[1])).toMatchObject({ playerId: sub.playerId })
			expect(t.mail.sendPlayerReplacementNotification).toHaveBeenCalledTimes(1)
			expect((await audits())[0]).toMatchObject({
				operation: "registration.player.replace",
				changes: { playerId: { before: partner.playerId, after: sub.playerId } },
			})
			expect((await changes())[0]).toMatchObject({ action: "replace" })
		})

		it("refuses a player already registered for the event", async () => {
			const { evt, reg } = await teesheet()
			const other = await createUser()
			await createRegistration(evt.id, [other])

			const res = await t
				.http(admin)
				.post(`/events/${evt.id}/groups/${reg.id}/replace`)
				.send({ slotId: reg.slotIds[1], playerId: other.playerId })

			expect(res.status).toBe(409)
		})
	})

	describe("POST /events/:eventId/swap", () => {
		it("swaps two players of different groups, and their fees", async () => {
			const { evt, me, reg } = await teesheet()
			const other = await createUser()
			const theirs = await createRegistration(evt.id, [other])
			const myFee = await payFee(evt.id, me, reg.slotIds[0])

			const res = await t
				.http(admin)
				.post(`/events/${evt.id}/swap`)
				.send({ slotAId: reg.slotIds[0], slotBId: theirs.slotIds[0] })

			expect(res.status).toBe(201)
			expect(await slot(reg.slotIds[0])).toMatchObject({ playerId: other.playerId })
			expect(await slot(theirs.slotIds[0])).toMatchObject({ playerId: me.playerId })
			expect(await fee(myFee.feeId)).toMatchObject({ registrationSlotId: theirs.slotIds[0] })
			expect(await audits()).toHaveLength(2)
			expect(await changes()).toHaveLength(2)
		})

		it("refuses two players of the same group", async () => {
			const { evt, reg } = await teesheet()
			const res = await t
				.http(admin)
				.post(`/events/${evt.id}/swap`)
				.send({ slotAId: reg.slotIds[0], slotBId: reg.slotIds[1] })
			expect(res.status).toBe(400)
		})
	})

	describe("PUT .../notes", () => {
		it("sets the group's notes", async () => {
			const { evt, reg } = await teesheet()

			const res = await t
				.http(admin)
				.put(`/events/${evt.id}/groups/${reg.id}/notes`)
				.send({ notes: "Needs a cart" })

			expect(res.status).toBe(200)
			expect(res.body).toEqual({ registrationId: reg.id, notes: "Needs a cart" })
			const [row] = await db().select().from(registration).where(eq(registration.id, reg.id))
			expect(row.notes).toBe("Needs a cart")
			expect((await audits())[0]).toMatchObject({ operation: "registration.notes.update" })
			expect((await changes())[0]).toMatchObject({ action: "update_notes" })
		})
	})
})
