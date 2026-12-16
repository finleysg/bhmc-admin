import { ThrottlerStorage, ThrottlerStorageService } from "@nestjs/throttler"

import { TurnstileService } from "../../src/content"
import { adminAuditEntry, contactMessage, pageContent } from "../../src/database"
import { createTestApp, TestApp } from "./support/app"
import { closeTestDb, resetDb, testDb } from "./support/db"
import { createUser, TestUser } from "./support/factories"

describe("page content and contact messages", () => {
	let t: TestApp
	let clubAdmin: TestUser
	const turnstile = { verify: jest.fn() }
	// The contact form's rate limit counts, fresh for each test.
	let throttled = new ThrottlerStorageService()
	const throttlerStorage = {
		increment: (...args: Parameters<ThrottlerStorageService["increment"]>) =>
			throttled.increment(...args),
	}

	beforeAll(async () => {
		t = await createTestApp({
			overrides: [
				[TurnstileService, turnstile],
				[ThrottlerStorage, throttlerStorage],
			],
		})
	})

	beforeEach(async () => {
		await resetDb()
		clubAdmin = await createUser({ roles: ["club-admin"] })
	})

	afterAll(async () => {
		throttled.onApplicationShutdown()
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

	describe("POST /public/contact", () => {
		const message = {
			fullName: "A Golfer",
			email: " golfer@example.com ",
			messageText: "How do I join?",
			turnstileToken: "token",
		}
		const send = (body: object) => t.http().post("/public/contact").send(body)

		beforeEach(() => {
			turnstile.verify.mockReset().mockResolvedValue(true)
			t.mail.sendContactMessage.mockClear()
			throttled.onApplicationShutdown()
			throttled = new ThrottlerStorageService()
		})

		it("saves the message and emails the officers, for anyone", async () => {
			const res = await send(message)

			expect(res.status).toBe(201)
			expect(turnstile.verify).toHaveBeenCalledWith("token", expect.any(String))
			const rows = await testDb().select().from(contactMessage)
			expect(rows).toMatchObject([
				{ fullName: "A Golfer", email: "golfer@example.com", messageText: "How do I join?" },
			])
			expect(t.mail.sendContactMessage).toHaveBeenCalledWith(
				[
					"president@bhmc.org",
					"vice-president@bhmc.org",
					"secretary@bhmc.org",
					"treasurer@bhmc.org",
				],
				{ fullName: "A Golfer", email: "golfer@example.com", messageText: "How do I join?" },
			)
		})

		it("answers a filled-in honeypot as sent, but saves and sends nothing", async () => {
			const res = await send({ ...message, website: "http://spam.example" })

			expect(res.status).toBe(201)
			expect(turnstile.verify).not.toHaveBeenCalled()
			expect(await testDb().select().from(contactMessage)).toEqual([])
			expect(t.mail.sendContactMessage).not.toHaveBeenCalled()
		})

		it("refuses a message Turnstile refuses", async () => {
			turnstile.verify.mockResolvedValue(false)

			const res = await send(message)

			expect(res.status).toBe(400)
			expect(await testDb().select().from(contactMessage)).toEqual([])
			expect(t.mail.sendContactMessage).not.toHaveBeenCalled()
		})

		it("refuses a missing token or field before asking Turnstile", async () => {
			const noToken = await send({ ...message, turnstileToken: undefined })
			const badEmail = await send({ ...message, email: "not-an-email" })
			const blankName = await send({ ...message, fullName: " " })

			expect([noToken.status, badEmail.status, blankName.status]).toEqual([400, 400, 400])
			expect(turnstile.verify).not.toHaveBeenCalled()
		})

		it("allows 5 messages an hour from one address", async () => {
			const statuses: number[] = []
			for (let i = 0; i < 6; i++) statuses.push((await send(message)).status)

			expect(statuses).toEqual([201, 201, 201, 201, 201, 429])
			expect(await testDb().select().from(contactMessage)).toHaveLength(5)
		})
	})

	it("is for Club Admins only", async () => {
		const eventAdmin = await createUser({ roles: ["event-admin"] })

		expect((await t.http(eventAdmin).get("/page-content")).status).toBe(403)
		expect((await t.http(eventAdmin).get("/contact-messages")).status).toBe(403)
	})
})
