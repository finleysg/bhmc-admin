import { eq } from "drizzle-orm"

import type { EventPayouts, EventPayoutTotals } from "@repo/domain/types"

import {
	adminAuditEntry,
	adminSetting,
	payoutSnooze,
	round,
	tournament,
	tournamentResult,
} from "../../src/database"
import { OwedPayoutsAlertSource } from "../../src/payouts"
import { EventsService } from "../../src/events"
import { createTestApp, TestApp } from "./support/app"
import { closeTestDb, resetDb, testDb } from "./support/db"
import { createEvent, createUser, TestUser } from "./support/factories"

describe("event payouts", () => {
	let t: TestApp
	let clerk: TestUser
	let superuser: TestUser
	let players: TestUser[]
	let eventId: number
	let creditId: number
	let skinsId: number

	beforeAll(async () => {
		t = await createTestApp()
	})

	afterAll(async () => {
		await t.close()
		await closeTestDb()
	})

	async function result(
		tournamentId: number,
		user: TestUser,
		amount: string,
		payoutType: string,
		payoutStatus = "Confirmed",
	) {
		await testDb().insert(tournamentResult).values({
			tournamentId,
			playerId: user.playerId,
			position: 1,
			amount,
			payoutType,
			payoutStatus,
			payoutTo: "Individual",
		})
	}

	beforeEach(async () => {
		await resetDb()
		t.mail.sendPayoutNotification.mockReset().mockResolvedValue(undefined)
		clerk = await createUser({ roles: ["payouts"] })
		superuser = await createUser({ superuser: true })
		players = [await createUser(), await createUser()]
		eventId = (await createEvent({ season: 2026, startDate: "2026-06-10" })).id
		const [r] = await testDb()
			.insert(round)
			.values({ eventId, roundNumber: 1, roundDate: "2026-06-10", ggId: "1" })
		const make = async (name: string, format: string, ggId: string) => {
			const [row] = await testDb()
				.insert(tournament)
				.values({ eventId, roundId: r.insertId, name, format, isNet: 1, ggId })
			return row.insertId
		}
		creditId = await make("Net", "stroke", "2")
		const proxyId = await make("Proxy", "user_scored", "3")
		skinsId = await make("Skins", "skins", "4")
		await result(creditId, players[0], "20.00", "Credit")
		await result(creditId, players[1], "10.00", "Credit")
		await result(proxyId, players[0], "25.00", "Credit")
		await result(skinsId, players[1], "40.00", "Cash")
	})

	const settle = (method: string, user = clerk) =>
		t.http(user).post(`/events/${eventId}/payouts/settle`).send({ method })
	const reverse = (body: object, user = superuser) =>
		t.http(user).post(`/events/${eventId}/payouts/reverse`).send(body)
	const statuses = async (tournamentId: number) =>
		(
			await testDb()
				.select()
				.from(tournamentResult)
				.where(eq(tournamentResult.tournamentId, tournamentId))
		).map((r) => r.payoutStatus)

	it("lists the season's payouts, and an event's by player", async () => {
		const list = await t.http(clerk).get("/payouts?season=2026").expect(200)
		expect(list.body as EventPayoutTotals[]).toEqual([
			expect.objectContaining({
				eventId,
				credit: { status: "Confirmed", total: 55 },
				cash: { status: "Confirmed", total: 40 },
			}),
		])

		const res = await t.http(clerk).get(`/events/${eventId}/payouts`).expect(200)
		const credit = (res.body as EventPayouts).groups.find((g) => g.method === "Credit")!
		expect(credit.players.map((p) => p.amount).sort()).toEqual([10, 45])
		expect(credit.settled).toBeNull()
	})

	it("posts credit: only credit, recording who, and emailing each player once", async () => {
		const res = await settle("Credit").expect(201)

		const [credit, cash] = (res.body as EventPayouts).groups
		expect(credit).toMatchObject({ status: "Posted", readyTotal: 0 })
		expect(credit.settled?.by).toBe(`${clerk.firstName} ${clerk.lastName}`)
		expect(cash.status).toBe("Confirmed")
		expect(t.mail.sendPayoutNotification).toHaveBeenCalledTimes(1)
		const [, date, recipients] = t.mail.sendPayoutNotification.mock.calls[0] as [
			string,
			string,
			{ totalAmount: number }[],
		]
		expect(date).toBe("Wednesday, June 10, 2026")
		expect(recipients.map((r) => r.totalAmount).sort()).toEqual([10, 45])
		expect(await testDb().select().from(adminAuditEntry)).toEqual([
			expect.objectContaining({ operation: "payouts.credit.post", actorId: clerk.id, eventId }),
		])
	})

	it("settles without emails for a superuser only", async () => {
		const quiet = (user: TestUser) =>
			t.http(user).post(`/events/${eventId}/payouts/settle`).send({ method: "Cash", notify: false })
		await quiet(clerk).expect(403)
		await quiet(await createUser({ roles: ["event-admin"] })).expect(403)
		expect(await statuses(skinsId)).toEqual(["Confirmed"])

		await quiet(superuser).expect(201)
		expect(await statuses(skinsId)).toEqual(["Delivered"])
		expect(t.mail.sendPayoutNotification).not.toHaveBeenCalled()
	})

	it("settles once when submitted twice at the same time", async () => {
		const results = await Promise.all([settle("Cash"), settle("Cash")])
		expect(results.map((r) => r.status).sort()).toEqual([201, 409])
		expect(t.mail.sendPayoutNotification).toHaveBeenCalledTimes(1)
		expect(await statuses(skinsId)).toEqual(["Delivered"])
	})

	it("refuses while any are Pending, and later settles only the new ones", async () => {
		await settle("Credit").expect(201)
		const late = await createUser()
		await result(creditId, late, "5.00", "Credit", "Pending")
		await settle("Credit").expect(400)

		const admin = await createUser({ roles: ["event-admin"] })
		await t.http(admin).post(`/events/${eventId}/close`).expect(201)
		expect(await statuses(creditId)).toEqual(["Posted", "Posted", "Confirmed"])
		await settle("Credit").expect(201)
		expect(t.mail.sendPayoutNotification).toHaveBeenLastCalledWith(
			expect.any(String),
			expect.any(String),
			[expect.objectContaining({ totalAmount: 5 })],
		)
	})

	it("keeps settled results when they are imported again", async () => {
		await settle("Cash").expect(201)
		const events = t.app.get(EventsService)

		await expect(events.deleteTournamentResults(skinsId)).rejects.toThrow(/posted or delivered/)
		expect(await statuses(skinsId)).toEqual(["Delivered"])
		await events.deleteTournamentResults(creditId)
		expect(await statuses(creditId)).toEqual([])
	})

	describe("reminders", () => {
		const DAY = 86_400_000
		const closed = (daysAgo: number) =>
			testDb()
				.update(tournamentResult)
				.set({
					payoutDate: new Date(Date.now() - daysAgo * DAY)
						.toISOString()
						.slice(0, 19)
						.replace("T", " "),
				})
		const reminders = async (daysFromNow = 0) =>
			(
				await t.app.get(OwedPayoutsAlertSource).findings(new Date(Date.now() + daysFromNow * DAY))
			).map((f) => f.title)
		const snooze = (method: string, days: number) =>
			t.http(clerk).post(`/events/${eventId}/payouts/snooze`).send({ method, days })

		it("waits each kind's days, then links Event Admins to the event's payouts", async () => {
			await closed(1)
			expect(await reminders()).toEqual([])

			await closed(4) // credit waits 3 days, cash 7
			const findings = await t.app.get(OwedPayoutsAlertSource).findings(new Date())
			expect(findings).toEqual([
				expect.objectContaining({
					title: expect.stringContaining("$55.00 of pro shop credit") as string,
					link: `https://admin.test/payouts/${eventId}`,
					recipients: [{ role: "event-admin" }],
				}),
			])

			await closed(8)
			expect(await reminders()).toHaveLength(2)
		})

		it("sends each kind to its own recipients", async () => {
			await closed(8)
			await testDb()
				.insert(adminSetting)
				.values({
					key: "payouts.cashAlertRecipients",
					value: ["treasurer@example.com"],
					updatedAt: "2026-12-01 00:00:00",
					updatedById: superuser.id,
				})
			const findings = await t.app.get(OwedPayoutsAlertSource).findings(new Date())
			expect(findings.map((f) => f.recipients)).toEqual([
				[{ role: "event-admin" }],
				[{ email: "treasurer@example.com" }],
			])
		})

		it("puts off one kind until the day chosen, audited", async () => {
			await closed(8)
			const res = await snooze("Cash", 5).expect(201)
			const cash = (res.body as EventPayouts).groups.find((g) => g.method === "Cash")
			expect(cash?.remindOn).toMatch(/^\d{4}-\d{2}-\d{2}$/)

			expect(await reminders()).toEqual([expect.stringContaining("credit")])
			expect(await reminders(4)).toHaveLength(1)
			expect(await reminders(5)).toHaveLength(2)

			await snooze("Cash", 1).expect(201) // changing it replaces it
			expect(await testDb().select().from(payoutSnooze)).toHaveLength(1)
			expect(await testDb().select().from(adminAuditEntry)).toHaveLength(2)
			await snooze("Cash", 0).expect(400)
		})

		it("stops once settled, and forgets the snooze", async () => {
			await closed(8)
			await snooze("Cash", 30).expect(201)
			await settle("Cash").expect(201)
			await settle("Credit").expect(201)
			expect(await reminders()).toEqual([])
			expect(await testDb().select().from(payoutSnooze)).toEqual([])
			await snooze("Cash", 5).expect(409)
		})
	})

	it("reverses for a superuser with a reason, audited, and no one else", async () => {
		await settle("Cash").expect(201)
		const body = { method: "Cash", reason: "Marked the wrong event" }
		await reverse(body, clerk).expect(403)
		await reverse(body, await createUser({ roles: ["event-admin"] })).expect(403)
		await reverse({ method: "Cash" }).expect(400)
		expect(await statuses(skinsId)).toEqual(["Delivered"])

		await reverse(body).expect(201)
		expect(await statuses(skinsId)).toEqual(["Confirmed"])
		const [entry] = await testDb()
			.select()
			.from(adminAuditEntry)
			.where(eq(adminAuditEntry.operation, "payouts.cash.reverse"))
		expect(entry.changes).toMatchObject({ reason: { after: "Marked the wrong event" } })
		await reverse(body).expect(409)
	})
})
