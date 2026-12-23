import { eq } from "drizzle-orm"

import type { EventPayouts, EventPayoutTotals } from "@repo/domain/types"

import { adminAuditEntry, round, tournament, tournamentResult } from "../../src/database"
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
