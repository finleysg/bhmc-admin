import { adminAuditEntry, announcement, announcementDocuments, document } from "../../src/database"
import { PublicSiteService } from "../../src/public-site"
import { createTestApp, TestApp } from "./support/app"
import { closeTestDb, resetDb, testDb } from "./support/db"
import { createEvent, createUser, TestUser } from "./support/factories"

describe("announcements", () => {
	let t: TestApp
	let clubAdmin: TestUser
	const revalidate = jest.fn().mockResolvedValue(undefined)

	beforeAll(async () => {
		t = await createTestApp({ overrides: [[PublicSiteService, { revalidate }]] })
	})

	beforeEach(async () => {
		await resetDb()
		revalidate.mockClear()
		clubAdmin = await createUser({ roles: ["club-admin"] })
	})

	afterAll(async () => {
		await t.close()
		await closeTestDb()
	})

	async function createDocument(title: string): Promise<number> {
		const [row] = await testDb()
			.insert(document)
			.values({
				title,
				documentType: "O",
				year: 2027,
				file: `documents/${title}.pdf`,
				createdBy: "test",
				lastUpdate: "2027-01-01 00:00:00",
			})
		return row.insertId
	}

	const news = {
		title: "Season opener",
		text: "Sign up **now**.",
		starts: "2027-04-01T12:00:00.000Z",
		expires: "2027-04-15T12:00:00.000Z",
	}

	const operations = async () =>
		(await testDb().select().from(adminAuditEntry)).map((e) => e.operation)

	it("adds an announcement with its event and documents, audits it, and clears the cache", async () => {
		const evt = await createEvent({ name: "Opener" })
		const flyer = await createDocument("Flyer")
		const rules = await createDocument("Rules")

		const res = await t
			.http(clubAdmin)
			.post("/announcements")
			.send({ ...news, eventId: evt.id, documentIds: [rules, flyer, rules] })

		expect(res.status).toBe(201)
		expect(res.body).toEqual({
			id: expect.any(Number) as number,
			title: "Season opener",
			text: "Sign up **now**.",
			visibility: "A",
			starts: "2027-04-01T12:00:00.000Z",
			expires: "2027-04-15T12:00:00.000Z",
			event: { id: evt.id, name: "Opener", startDate: "2027-05-05" },
			documents: [
				{ id: flyer, title: "Flyer", documentType: "O", year: 2027 },
				{ id: rules, title: "Rules", documentType: "O", year: 2027 },
			],
		})
		expect(await operations()).toEqual(["announcement.create"])
		expect(revalidate).toHaveBeenCalledWith(["announcements"])
	})

	it("lists latest start first, searches, filters by status, and pages", async () => {
		const now = Date.now()
		const at = (days: number) => new Date(now + days * 86_400_000).toISOString()
		for (const [title, starts, expires] of [
			["Past", at(-20), at(-10)],
			["Now", at(-1), at(1)],
			["Soon", at(5), at(10)],
		] as const) {
			await t.http(clubAdmin).post("/announcements").send({ title, text: "x", starts, expires })
		}

		const all = await t.http(clubAdmin).get("/announcements")
		const titles = (path: string) =>
			t
				.http(clubAdmin)
				.get(path)
				.then((r) => (r.body as { items: { title: string }[] }).items.map((a) => a.title))

		expect(all.body).toMatchObject({ total: 3, page: 1, pageSize: 25 })
		expect(await titles("/announcements")).toEqual(["Soon", "Now", "Past"])
		expect(await titles("/announcements?status=current")).toEqual(["Now"])
		expect(await titles("/announcements?status=upcoming")).toEqual(["Soon"])
		expect(await titles("/announcements?status=expired")).toEqual(["Past"])
		expect(await titles("/announcements?q=soo")).toEqual(["Soon"])
		const second = await t.http(clubAdmin).get("/announcements?page=2&pageSize=25")
		expect(second.body).toMatchObject({ items: [], total: 3, page: 2 })
		expect((await t.http(clubAdmin).get("/announcements?pageSize=10")).status).toBe(400)
	})

	it("changes only the fields given, replaces its documents, and audits the change", async () => {
		const flyer = await createDocument("Flyer")
		const rules = await createDocument("Rules")
		const created = await t
			.http(clubAdmin)
			.post("/announcements")
			.send({ ...news, documentIds: [flyer] })
		const id = (created.body as { id: number }).id

		const changed = await t
			.http(clubAdmin)
			.patch(`/announcements/${id}`)
			.send({ visibility: "M", documentIds: [rules] })
		const unchanged = await t
			.http(clubAdmin)
			.patch(`/announcements/${id}`)
			.send({ visibility: "M" })

		expect(changed.body).toMatchObject({
			title: "Season opener",
			visibility: "M",
			documents: [{ id: rules }],
		})
		expect(unchanged.status).toBe(200)
		const entries = await testDb().select().from(adminAuditEntry)
		expect(entries.map((e) => [e.operation, e.changes])).toEqual([
			["announcement.create", expect.anything()],
			[
				"announcement.update",
				{
					visibility: { before: "A", after: "M" },
					documentIds: { before: [flyer], after: [rules] },
				},
			],
		])
		expect(revalidate).toHaveBeenCalledTimes(2)
	})

	it("treats text the browser resubmits with CRLF line breaks as unchanged", async () => {
		const created = await t
			.http(clubAdmin)
			.post("/announcements")
			.send({ ...news, text: "Line one\n\nLine two" })
		const id = (created.body as { id: number }).id

		const saved = await t
			.http(clubAdmin)
			.patch(`/announcements/${id}`)
			.send({ text: "Line one\r\n\r\nLine two" })

		expect((saved.body as { text: string }).text).toBe("Line one\n\nLine two")
		expect(await operations()).toEqual(["announcement.create"])
	})

	it("refuses bad dates, an unknown visibility, a missing event or document", async () => {
		const res = (body: object) => t.http(clubAdmin).post("/announcements").send(body)

		expect((await res({ ...news, expires: news.starts })).status).toBe(400)
		expect((await res({ ...news, starts: "someday" })).status).toBe(400)
		expect((await res({ ...news, visibility: "Z" })).status).toBe(400)
		expect((await res({ ...news, title: " " })).status).toBe(400)
		expect((await res({ ...news, eventId: 9999 })).status).toBe(400)
		expect((await res({ ...news, documentIds: [9999] })).status).toBe(400)
		expect(await testDb().select().from(announcement)).toEqual([])
		expect((await t.http(clubAdmin).get("/announcements/9999")).status).toBe(404)
	})

	it("deletes an announcement and its document links, keeping the documents", async () => {
		const flyer = await createDocument("Flyer")
		const created = await t
			.http(clubAdmin)
			.post("/announcements")
			.send({ ...news, documentIds: [flyer] })
		const id = (created.body as { id: number }).id

		const removed = await t.http(clubAdmin).delete(`/announcements/${id}`)

		expect(removed.status).toBe(204)
		expect(await testDb().select().from(announcement)).toEqual([])
		expect(await testDb().select().from(announcementDocuments)).toEqual([])
		expect(await testDb().select().from(document)).toHaveLength(1)
		expect(await operations()).toEqual(["announcement.create", "announcement.delete"])
		expect((await t.http(clubAdmin).delete(`/announcements/${id}`)).status).toBe(404)
	})

	it("is for Club Admins only", async () => {
		const eventAdmin = await createUser({ roles: ["event-admin"] })

		expect((await t.http(eventAdmin).get("/announcements")).status).toBe(403)
		expect((await t.http(eventAdmin).post("/announcements").send(news)).status).toBe(403)
	})
})
