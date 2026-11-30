import { ace, adminAuditEntry, boardMember, damCup } from "../../src/database"
import { createTestApp, TestApp } from "./support/app"
import { closeTestDb, resetDb, testDb } from "./support/db"
import { createUser, TestUser } from "./support/factories"

describe("club records", () => {
	let t: TestApp
	let clubAdmin: TestUser
	let golfer: TestUser

	beforeAll(async () => {
		t = await createTestApp()
	})

	beforeEach(async () => {
		await resetDb()
		clubAdmin = await createUser({ roles: ["club-admin"] })
		golfer = await createUser()
	})

	afterAll(async () => {
		await t.close()
		await closeTestDb()
	})

	const operations = async () =>
		(await testDb().select().from(adminAuditEntry)).map((e) => [e.operation, e.changes])

	describe("/aces", () => {
		it("records an ace, lists it by season with the player's name, and audits it", async () => {
			const res = await t.http(clubAdmin).post("/aces").send({
				season: 2026,
				holeName: "East 7",
				playerId: golfer.playerId,
				shotDate: "2026-06-17",
			})
			await t
				.http(clubAdmin)
				.post("/aces")
				.send({ season: 2025, holeName: "West 3", playerId: golfer.playerId })

			expect(res.status).toBe(201)
			expect(res.body).toEqual({
				id: expect.any(Number) as number,
				season: 2026,
				holeName: "East 7",
				player: { id: golfer.playerId, firstName: golfer.firstName, lastName: golfer.lastName },
				shotDate: "2026-06-17",
			})
			const list = await t.http(clubAdmin).get("/aces?season=2026")
			expect(list.body).toMatchObject({ total: 1, items: [{ holeName: "East 7" }] })
			const byPlayer = await t.http(clubAdmin).get(`/aces?q=${encodeURIComponent(golfer.lastName)}`)
			expect(byPlayer.body).toMatchObject({ total: 2 })
			const byHole = await t.http(clubAdmin).get("/aces?q=west")
			expect(byHole.body).toMatchObject({ total: 1, items: [{ holeName: "West 3" }] })
			const one = await t.http(clubAdmin).get(`/aces/${(res.body as { id: number }).id}`)
			expect(one.body).toEqual(res.body)
			const [[operation]] = await operations()
			expect(operation).toBe("ace.create")
		})

		it("changes only the fields given, and audits only what changed", async () => {
			const created = await t.http(clubAdmin).post("/aces").send({
				season: 2026,
				holeName: "East 7",
				playerId: golfer.playerId,
				shotDate: "2026-06-17",
			})
			const id = (created.body as { id: number }).id

			const res = await t.http(clubAdmin).patch(`/aces/${id}`).send({ holeName: "East 8" })
			await t.http(clubAdmin).patch(`/aces/${id}`).send({ holeName: "East 8" })

			expect(res.body).toMatchObject({ holeName: "East 8", shotDate: "2026-06-17", season: 2026 })
			expect((await operations()).slice(1)).toEqual([
				["ace.update", { holeName: { before: "East 7", after: "East 8" } }],
			])
		})

		it("refuses a missing player and a bad date", async () => {
			const missing = await t
				.http(clubAdmin)
				.post("/aces")
				.send({ season: 2026, holeName: "E7", playerId: 99999 })
			const badDate = await t
				.http(clubAdmin)
				.post("/aces")
				.send({ season: 2026, holeName: "E7", playerId: golfer.playerId, shotDate: "June 17" })

			expect(missing.status).toBe(400)
			expect(badDate.status).toBe(400)
			expect(await testDb().select().from(ace)).toEqual([])
		})

		it("deletes an ace", async () => {
			const created = await t
				.http(clubAdmin)
				.post("/aces")
				.send({ season: 2026, holeName: "E7", playerId: golfer.playerId })

			const res = await t.http(clubAdmin).delete(`/aces/${(created.body as { id: number }).id}`)

			expect(res.status).toBe(204)
			expect(await testDb().select().from(ace)).toEqual([])
			expect((await operations()).at(-1)![0]).toBe("ace.delete")
		})
	})

	describe("/board-members", () => {
		it("adds, changes, and removes a board member", async () => {
			const created = await t
				.http(clubAdmin)
				.post("/board-members")
				.send({ playerId: golfer.playerId, role: "Treasurer", termExpires: 2027 })
			const id = (created.body as { id: number }).id
			const changed = await t
				.http(clubAdmin)
				.patch(`/board-members/${id}`)
				.send({ termExpires: 2029 })
			const listed = await t.http(clubAdmin).get("/board-members")
			const removed = await t.http(clubAdmin).delete(`/board-members/${id}`)

			expect(created.status).toBe(201)
			expect(changed.body).toMatchObject({
				role: "Treasurer",
				termExpires: 2029,
				player: { id: golfer.playerId },
			})
			expect(listed.body).toMatchObject({ total: 1, items: [{ role: "Treasurer" }] })
			expect(removed.status).toBe(204)
			expect(await testDb().select().from(boardMember)).toEqual([])
			expect((await operations()).map(([op]) => op)).toEqual([
				"board-member.create",
				"board-member.update",
				"board-member.delete",
			])
		})
	})

	describe("/dam-cup", () => {
		it("records a season's result as numbers, newest first", async () => {
			await t
				.http(clubAdmin)
				.post("/dam-cup")
				.send({ season: 2025, goodGuys: 47, badGuys: 17, site: "Bunker Hills GC" })
			const res = await t
				.http(clubAdmin)
				.post("/dam-cup")
				.send({ season: 2026, goodGuys: 26.5, badGuys: 37.5, site: "Edinburgh USA" })

			expect(res.status).toBe(201)
			expect(res.body).toMatchObject({ season: 2026, goodGuys: 26.5, badGuys: 37.5 })
			const [row] = await testDb().select().from(damCup).orderBy(damCup.season)
			expect(row.goodGuys).toBe("47.0")
			const list = await t.http(clubAdmin).get("/dam-cup")
			expect((list.body as { items: { season: number }[] }).items.map((d) => d.season)).toEqual([
				2026, 2025,
			])
			const firstPage = await t.http(clubAdmin).get("/dam-cup?page=2&pageSize=25")
			expect(firstPage.body).toMatchObject({ items: [], total: 2, page: 2 })
			expect((await t.http(clubAdmin).get("/dam-cup?page=0")).status).toBe(400)
		})

		it("refuses a second result for a season, also when changing the season", async () => {
			await t
				.http(clubAdmin)
				.post("/dam-cup")
				.send({ season: 2025, goodGuys: 47, badGuys: 17, site: "Bunker Hills GC" })
			const other = await t
				.http(clubAdmin)
				.post("/dam-cup")
				.send({ season: 2026, goodGuys: 30, badGuys: 34, site: "Edinburgh USA" })

			const dup = await t
				.http(clubAdmin)
				.post("/dam-cup")
				.send({ season: 2025, goodGuys: 1, badGuys: 1, site: "x" })
			const moved = await t
				.http(clubAdmin)
				.patch(`/dam-cup/${(other.body as { id: number }).id}`)
				.send({ season: 2025 })

			expect(dup.status).toBe(409)
			expect(moved.status).toBe(409)
		})

		it("audits a score change as numbers and refuses scores that aren't whole or half points", async () => {
			const created = await t
				.http(clubAdmin)
				.post("/dam-cup")
				.send({ season: 2026, goodGuys: 30, badGuys: 34, site: "Edinburgh USA" })
			const id = (created.body as { id: number }).id

			await t.http(clubAdmin).patch(`/dam-cup/${id}`).send({ goodGuys: 30.5, badGuys: 33.5 })
			const bad = await t.http(clubAdmin).patch(`/dam-cup/${id}`).send({ goodGuys: 30.25 })

			expect(bad.status).toBe(400)
			expect((await operations()).at(-1)).toEqual([
				"dam-cup.update",
				{ goodGuys: { before: 30, after: 30.5 }, badGuys: { before: 34, after: 33.5 } },
			])
		})
	})

	it("is for Club Admins only", async () => {
		const eventAdmin = await createUser({ roles: ["event-admin"] })

		for (const path of ["/aces", "/board-members", "/dam-cup"]) {
			expect((await t.http(eventAdmin).get(path)).status).toBe(403)
			expect((await t.http(golfer).post(path).send({})).status).toBe(403)
		}
	})
})
