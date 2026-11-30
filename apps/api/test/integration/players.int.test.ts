import { player } from "../../src/database"
import { createTestApp, TestApp } from "./support/app"
import { closeTestDb, resetDb, testDb } from "./support/db"
import { createUser, TestUser } from "./support/factories"

describe("GET /players", () => {
	let t: TestApp
	let clubAdmin: TestUser

	beforeAll(async () => {
		t = await createTestApp()
	})

	beforeEach(async () => {
		await resetDb()
		clubAdmin = await createUser({ roles: ["club-admin"] })
		await testDb()
			.insert(player)
			.values([
				{
					firstName: "Mike",
					lastName: "Zane",
					email: "mz@example.com",
					ghin: "1234567",
					tee: "Club",
					saveLastCard: 0,
					isMember: 1,
				},
				{
					firstName: "Ann",
					lastName: "Able",
					email: "aa@example.com",
					tee: "Gold",
					saveLastCard: 0,
					isMember: 0,
				},
				{
					firstName: "Bob",
					lastName: "Able",
					email: "ba@example.com",
					tee: "Club",
					saveLastCard: 0,
					isMember: 1,
				},
			])
	})

	afterAll(async () => {
		await t.close()
		await closeTestDb()
	})

	const names = (path: string) =>
		t
			.http(clubAdmin)
			.get(path)
			.then((r) =>
				(r.body as { items: { firstName: string; lastName: string }[] }).items.map(
					(p) => `${p.firstName} ${p.lastName}`,
				),
			)

	it("lists players by last then first name, and pages", async () => {
		const all = await t.http(clubAdmin).get("/players")
		const second = await t.http(clubAdmin).get("/players?page=2&pageSize=25")

		// The club admin's own player record (Test UserN) is listed too.
		expect(all.body).toMatchObject({ total: 4, page: 1, pageSize: 25 })
		expect((await names("/players")).filter((n) => !n.startsWith("Test"))).toEqual([
			"Ann Able",
			"Bob Able",
			"Mike Zane",
		])
		expect(second.body).toMatchObject({ items: [], total: 4, page: 2 })
		expect((await t.http(clubAdmin).get("/players?pageSize=30")).status).toBe(400)
	})

	it("searches a full name, email, or GHIN, and filters by membership", async () => {
		expect(await names("/players?q=mike zane")).toEqual(["Mike Zane"])
		expect(await names("/players?q=aa@example")).toEqual(["Ann Able"])
		expect(await names("/players?q=34567")).toEqual(["Mike Zane"])
		expect(await names("/players?member=no")).toEqual(["Ann Able"])
		expect(await names("/players?q=able&member=yes")).toEqual(["Bob Able"])
	})

	it("is for Event Admins and Club Admins", async () => {
		const eventAdmin = await createUser({ roles: ["event-admin"] })
		const member = await createUser()

		expect((await t.http(eventAdmin).get("/players")).status).toBe(200)
		expect((await t.http(member).get("/players")).status).toBe(403)
	})
})
