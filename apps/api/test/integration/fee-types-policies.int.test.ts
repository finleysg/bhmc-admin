import { adminAuditEntry, feeType, policy } from "../../src/database"
import { createTestApp, TestApp } from "./support/app"
import { closeTestDb, resetDb, testDb } from "./support/db"
import { createEvent, createUser, TestUser } from "./support/factories"

describe("fee types and policies", () => {
	let t: TestApp
	let eventAdmin: TestUser
	let clubAdmin: TestUser

	beforeAll(async () => {
		t = await createTestApp()
	})

	beforeEach(async () => {
		await resetDb()
		eventAdmin = await createUser({ roles: ["event-admin"] })
		clubAdmin = await createUser({ roles: ["club-admin"] })
	})

	afterAll(async () => {
		await t.close()
		await closeTestDb()
	})

	const operations = async () =>
		(await testDb().select().from(adminAuditEntry)).map((e) => [e.operation, e.changes])

	describe("/fee-types", () => {
		it("adds a fee type with the default payout and restriction, and lists its uses", async () => {
			await createEvent()

			const res = await t
				.http(eventAdmin)
				.post("/fee-types")
				.send({ name: "Deuce Pot", code: "DP" })
			const list = await t.http(eventAdmin).get("/fee-types")

			expect(res.status).toBe(201)
			expect(res.body).toMatchObject({
				name: "Deuce Pot",
				code: "DP",
				payout: "Credit",
				restriction: "None",
				eventFees: 0,
			})
			expect((list.body as { items: unknown[] }).items).toEqual(
				expect.arrayContaining([expect.objectContaining({ code: "GF", eventFees: 1 })]),
			)
			const choices = await t.http(eventAdmin).get("/fee-types/choices")
			expect(choices.body).toEqual(
				expect.arrayContaining([{ id: expect.any(Number) as number, name: "Deuce Pot" }]),
			)
			const filtered = await t.http(eventAdmin).get("/fee-types?q=deuce&payout=Credit")
			expect(filtered.body).toMatchObject({ total: 1, items: [{ name: "Deuce Pot" }] })
			const one = await t.http(eventAdmin).get(`/fee-types/${(res.body as { id: number }).id}`)
			expect(one.body).toMatchObject({ name: "Deuce Pot", eventFees: 0 })
			const [[operation]] = await operations()
			expect(operation).toBe("fee-type.create")
		})

		it("changes only the fields given and refuses a name already taken", async () => {
			const a = await t.http(eventAdmin).post("/fee-types").send({ name: "Deuce Pot", code: "DP" })
			await t.http(eventAdmin).post("/fee-types").send({ name: "Proxies", code: "PX" })
			const id = (a.body as { id: number }).id

			const changed = await t
				.http(eventAdmin)
				.patch(`/fee-types/${id}`)
				.send({ restriction: "Members" })
			const taken = await t.http(eventAdmin).patch(`/fee-types/${id}`).send({ name: "Proxies" })
			const dup = await t.http(eventAdmin).post("/fee-types").send({ name: "Proxies", code: "X" })
			const badPayout = await t.http(eventAdmin).patch(`/fee-types/${id}`).send({ payout: "Gold" })

			expect(changed.body).toMatchObject({ name: "Deuce Pot", restriction: "Members" })
			expect(taken.status).toBe(409)
			expect(dup.status).toBe(409)
			expect(badPayout.status).toBe(400)
			expect((await operations()).at(-1)).toEqual([
				"fee-type.update",
				{ restriction: { before: "None", after: "Members" } },
			])
		})

		it("deletes only a fee type no event fee uses", async () => {
			await createEvent()
			const [used] = await testDb().select().from(feeType)
			const unused = await t
				.http(eventAdmin)
				.post("/fee-types")
				.send({ name: "Deuce Pot", code: "DP" })

			expect((await t.http(eventAdmin).delete(`/fee-types/${used.id}`)).status).toBe(409)
			expect(
				(await t.http(eventAdmin).delete(`/fee-types/${(unused.body as { id: number }).id}`))
					.status,
			).toBe(204)
			expect(await testDb().select().from(feeType)).toHaveLength(1)
		})

		it("is for Event Admins only", async () => {
			expect((await t.http(clubAdmin).get("/fee-types")).status).toBe(403)
			expect(
				(await t.http(clubAdmin).post("/fee-types").send({ name: "X", code: "X" })).status,
			).toBe(403)
		})
	})

	describe("/policies", () => {
		const rule = {
			policyType: "R",
			title: "Out of bounds",
			description: "White stakes are **OB**.",
		}

		it("adds, lists by type, changes, and deletes a policy, auditing each", async () => {
			const created = await t.http(clubAdmin).post("/policies").send(rule)
			await t
				.http(clubAdmin)
				.post("/policies")
				.send({ policyType: "P", title: "Refunds", description: "Ask the treasurer." })
			const id = (created.body as { id: number }).id

			const rules = await t.http(clubAdmin).get("/policies?type=R")
			const changed = await t
				.http(clubAdmin)
				.patch(`/policies/${id}`)
				.send({ description: "White stakes are out of bounds." })
			const removed = await t.http(clubAdmin).delete(`/policies/${id}`)

			expect(created.status).toBe(201)
			expect((rules.body as { items: { title: string }[] }).items.map((p) => p.title)).toEqual([
				"Out of bounds",
			])
			const searched = await t.http(clubAdmin).get("/policies?q=treasurer")
			expect(searched.body).toMatchObject({ total: 1, items: [{ title: "Refunds" }] })
			expect(changed.body).toMatchObject({ title: "Out of bounds", policyType: "R" })
			expect(removed.status).toBe(204)
			expect(await testDb().select().from(policy)).toHaveLength(1)
			expect((await operations()).map(([op]) => op)).toEqual([
				"policy.create",
				"policy.create",
				"policy.update",
				"policy.delete",
			])
		})

		it("refuses an unknown type and an empty description", async () => {
			const badType = await t
				.http(clubAdmin)
				.post("/policies")
				.send({ ...rule, policyType: "Z" })
			const empty = await t
				.http(clubAdmin)
				.post("/policies")
				.send({ ...rule, description: " " })

			expect(badType.status).toBe(400)
			expect(empty.status).toBe(400)
		})

		it("is for Club Admins only", async () => {
			expect((await t.http(eventAdmin).get("/policies")).status).toBe(403)
		})
	})
})
