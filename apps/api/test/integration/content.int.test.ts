import { adminAuditEntry, contactMessage, pageContent } from "../../src/database"
import { createTestApp, TestApp } from "./support/app"
import { closeTestDb, resetDb, testDb } from "./support/db"
import { createUser, TestUser } from "./support/factories"

describe("page content and contact messages", () => {
	let t: TestApp
	let clubAdmin: TestUser

	beforeAll(async () => {
		t = await createTestApp()
	})

	beforeEach(async () => {
		await resetDb()
		clubAdmin = await createUser({ roles: ["club-admin"] })
	})

	afterAll(async () => {
		await t.close()
		await closeTestDb()
	})

	describe("/page-content", () => {
		const seed = async () => {
			await testDb()
				.insert(pageContent)
				.values([
					{ key: "membership", title: "Membership Information", content: "Join **today**." },
					{ key: "about-us", title: "About the Club", content: "Since 1968." },
				])
			const [row] = await testDb().select().from(pageContent)
			return row.id
		}

		it("lists by key, searches, and pages", async () => {
			await seed()

			const all = await t.http(clubAdmin).get("/page-content")
			const searched = await t.http(clubAdmin).get("/page-content?q=1968")
			const second = await t.http(clubAdmin).get("/page-content?page=2&pageSize=25")

			expect(all.body).toMatchObject({
				total: 2,
				page: 1,
				pageSize: 25,
				items: [{ key: "about-us" }, { key: "membership" }],
			})
			expect(searched.body).toMatchObject({ total: 1, items: [{ key: "about-us" }] })
			expect(second.body).toMatchObject({ items: [], total: 2, page: 2 })
			expect((await t.http(clubAdmin).get("/page-content?pageSize=10")).status).toBe(400)
		})

		it("changes the title and text, never the key, and audits the change", async () => {
			const id = await seed()

			const changed = await t
				.http(clubAdmin)
				.patch(`/page-content/${id}`)
				.send({ content: "Join **now**.", key: "other" })
			const cleared = await t.http(clubAdmin).patch(`/page-content/${id}`).send({ title: " " })
			const same = await t.http(clubAdmin).patch(`/page-content/${id}`).send({ title: null })
			const empty = await t.http(clubAdmin).patch(`/page-content/${id}`).send({ content: " " })
			const missing = await t.http(clubAdmin).patch("/page-content/9999").send({ content: "x" })

			expect(changed.body).toMatchObject({
				id,
				key: "membership",
				title: "Membership Information",
				content: "Join **now**.",
			})
			expect(cleared.body).toMatchObject({ key: "membership", title: null })
			expect(same.status).toBe(200)
			expect(empty.status).toBe(400)
			expect(missing.status).toBe(404)
			expect((await t.http(clubAdmin).get(`/page-content/${id}`)).body).toMatchObject({
				content: "Join **now**.",
			})
			const entries = await testDb().select().from(adminAuditEntry)
			expect(entries.map((e) => [e.operation, e.entityType, e.changes])).toEqual([
				[
					"page-content.update",
					"page_content",
					{ content: { before: "Join **today**.", after: "Join **now**." } },
				],
				[
					"page-content.update",
					"page_content",
					{ title: { before: "Membership Information", after: null } },
				],
			])
		})
	})

	describe("/contact-messages", () => {
		it("lists newest first, searches, pages, and shows one message", async () => {
			await testDb()
				.insert(contactMessage)
				.values([
					{
						fullName: "Old Sender",
						email: "old@example.com",
						messageText: "Tee times?",
						messageDate: "2026-04-01 12:00:00",
					},
					{
						fullName: "New Sender",
						email: "new@example.com",
						messageText: "How do I join?",
						messageDate: "2026-05-01 12:00:00",
					},
				])

			const all = await t.http(clubAdmin).get("/contact-messages")
			const searched = await t.http(clubAdmin).get("/contact-messages?q=join")
			const second = await t.http(clubAdmin).get("/contact-messages?page=2")
			const id = (all.body as { items: { id: number }[] }).items[0].id
			const one = await t.http(clubAdmin).get(`/contact-messages/${id}`)

			expect(all.body).toMatchObject({
				total: 2,
				items: [{ fullName: "New Sender" }, { fullName: "Old Sender" }],
			})
			expect(searched.body).toMatchObject({ total: 1, items: [{ email: "new@example.com" }] })
			expect(second.body).toMatchObject({ items: [], total: 2, page: 2 })
			expect(one.body).toEqual({
				id,
				fullName: "New Sender",
				email: "new@example.com",
				messageText: "How do I join?",
				messageDate: "2026-05-01T12:00:00.000Z",
			})
			expect((await t.http(clubAdmin).get("/contact-messages/9999")).status).toBe(404)
			expect((await t.http(clubAdmin).get("/contact-messages?pageSize=7")).status).toBe(400)
		})

		it("has no write endpoints", async () => {
			expect((await t.http(clubAdmin).post("/contact-messages").send({})).status).toBe(404)
		})
	})

	it("is for Club Admins only", async () => {
		const eventAdmin = await createUser({ roles: ["event-admin"] })

		expect((await t.http(eventAdmin).get("/page-content")).status).toBe(403)
		expect((await t.http(eventAdmin).get("/contact-messages")).status).toBe(403)
	})
})
