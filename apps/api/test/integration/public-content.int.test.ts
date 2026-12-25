import {
	ace,
	announcement,
	announcementDocuments,
	boardMember,
	champion,
	damCup,
	document,
	lowScore,
	pageContent,
	policy,
	staticDocument,
} from "../../src/database"

import { createTestApp, TestApp } from "./support/app"
import { closeTestDb, resetDb, testDb } from "./support/db"
import { createEvent, createUser, TestUser } from "./support/factories"

describe("public club content", () => {
	let t: TestApp
	let user: TestUser

	beforeAll(async () => {
		t = await createTestApp()
	})

	beforeEach(async () => {
		await resetDb()
		user = await createUser()
	})

	afterAll(async () => {
		await t.close()
		await closeTestDb()
	})

	/** The body of a read by someone not signed in. */
	const get = async (path: string) => {
		const res = await t.http().get(`/public/${path}`)
		expect(res.status).toBe(200)
		return res.body as Record<string, unknown>[]
	}
	const name = () => ({ id: user.playerId, first_name: user.firstName, last_name: user.lastName })
	const addDocument = async (values: Partial<typeof document.$inferInsert> = {}) => {
		const [{ insertId }] = await testDb()
			.insert(document)
			.values({
				year: 2026,
				title: "Bylaws",
				documentType: "O",
				file: "documents/2026/bylaws.pdf",
				createdBy: "Test",
				lastUpdate: "2026-03-08 16:00:00.000000",
				...values,
			})
		return insertId
	}

	it("lists the announcements on display now, newest first, with their documents", async () => {
		const values = { text: "Text", visibility: "A", expires: "2099-01-01 00:00:00" }
		const add = async (title: string, more: Partial<typeof announcement.$inferInsert> = {}) => {
			const [{ insertId }] = await testDb()
				.insert(announcement)
				.values({ ...values, title, starts: "2020-01-01 00:00:00", ...more })
			return insertId
		}
		const first = await add("First")
		await add("Second", { visibility: "M" })
		await add("Upcoming", { starts: "2098-01-01 00:00:00" })
		await add("Expired", { expires: "2020-01-02 00:00:00" })
		const ev = await createEvent()
		const documentId = await addDocument({ eventId: ev.id })
		await testDb().insert(announcementDocuments).values({ announcementId: first, documentId })

		const news = await get("news")

		expect(news).toMatchObject([
			{ title: "Second", visibility: "M", documents: [] },
			{ id: first, title: "First", visibility: "A", starts: "2020-01-01T00:00:00.000Z" },
		])
		expect(news[1].documents).toEqual([
			{
				id: documentId,
				year: 2026,
				title: "Bylaws",
				document_type: "O",
				file: "https://media.test/documents/2026/bylaws.pdf",
				event: ev.id,
				event_type: ev.eventType,
				last_update: "2026-03-08T16:00:00.000Z",
			},
		])
	})

	it("finds page content by key and policies by type", async () => {
		await testDb()
			.insert(pageContent)
			.values([
				{ key: "about-us", title: "About", content: "Hello" },
				{ key: "dam-cup", title: null, content: "Cup" },
			])
		await testDb()
			.insert(policy)
			.values([
				{ policyType: "R", title: "Rule", description: "R" },
				{ policyType: "P", title: "Policy", description: "P" },
			])

		expect(await get("page-content")).toHaveLength(2)
		expect(await get("page-content?key=about-us")).toMatchObject([
			{ key: "about-us", title: "About", content: "Hello" },
		])
		expect(await get("page-content?key=none")).toEqual([])
		expect(await get("policies?policy_type=R")).toMatchObject([
			{ policy_type: "R", title: "Rule", description: "R" },
		])
	})

	it("filters documents and lists the latest year first", async () => {
		const ev = await createEvent()
		await addDocument({ title: "Old", documentType: "D", year: 2024 })
		await addDocument({ title: "New", documentType: "D", year: 2025, file: null })
		await addDocument({ title: "Tee times", documentType: "T", eventId: ev.id })
		const titles = async (query: string) => (await get(`documents${query}`)).map((d) => d.title)

		expect(await titles("")).toEqual(["Tee times", "New", "Old"])
		expect(await titles("?type=D")).toEqual(["New", "Old"])
		expect(await titles("?year=2024")).toEqual(["Old"])
		expect(await titles(`?event_id=${ev.id}`)).toEqual(["Tee times"])
		expect((await t.http().get("/public/documents?event_id=x")).status).toBe(400)
	})

	it("finds a club document by its code", async () => {
		const documentId = await addDocument()
		await testDb().insert(staticDocument).values({ code: "BYLAW", documentId })

		expect(await get("static-documents?code=BYLAW")).toMatchObject([
			{ code: "BYLAW", document: { id: documentId, title: "Bylaws" } },
		])
		expect(await get("static-documents?code=FIN")).toEqual([])
	})

	it("names players without their contact details", async () => {
		const other = await createUser()
		const ev = await createEvent({ season: 2026 })
		await testDb()
			.insert(boardMember)
			.values({ playerId: user.playerId, role: "President", termExpires: 2027 })
		await testDb()
			.insert(ace)
			.values([
				{ season: 2025, holeName: "East 2", playerId: user.playerId, shotDate: "2025-06-01" },
				{ season: 2026, holeName: "North 3", playerId: user.playerId, shotDate: null },
				{ season: 2026, holeName: "West 8", playerId: other.playerId, shotDate: "2026-07-01" },
			])
		await testDb()
			.insert(champion)
			.values([
				{
					season: 2026,
					eventId: ev.id,
					eventName: "Old name",
					flight: "Champ",
					playerId: user.playerId,
					score: 70,
					isNet: 1,
				},
				{
					season: 2025,
					eventName: "Major",
					flight: "First",
					playerId: other.playerId,
					score: 75,
					isNet: 0,
				},
			])
		await testDb()
			.insert(lowScore)
			.values({ season: 2026, courseName: "East", playerId: user.playerId, score: 66, isNet: 0 })

		expect(await get("board")).toEqual([
			{ id: expect.any(Number) as number, player: name(), role: "President", term_expires: 2027 },
		])
		expect((await get("aces?season=2026")).map((a) => a.hole_name)).toEqual(["North 3", "West 8"])
		expect((await get(`aces?player_id=${user.playerId}`)).map((a) => a.season)).toEqual([
			2026, 2025,
		])
		expect((await get("aces?season=2025"))[0]).toMatchObject({
			player: name(),
			shot_date: "2025-06-01",
		})
		expect(await get("champions?season=2026")).toEqual([
			{
				id: expect.any(Number) as number,
				season: 2026,
				event: ev.id,
				event_name: "Old name",
				event_display_name: ev.name,
				event_start_date: ev.startDate,
				flight: "Champ",
				player: name(),
				team_id: null,
				score: 70,
				is_net: true,
			},
		])
		expect(await get(`champions?player=${other.playerId}`)).toMatchObject([
			{ event: null, event_display_name: null, event_start_date: null, is_net: false },
		])
		expect(await get("low-scores?season=2026")).toMatchObject([
			{ course_name: "East", player: name(), score: 66, is_net: false },
		])
	})

	it("lists the Dam Cup results, latest season first", async () => {
		await testDb()
			.insert(damCup)
			.values([
				{ season: 2025, goodGuys: "10.0", badGuys: "14.0", site: "Away" },
				{ season: 2026, goodGuys: "12.5", badGuys: "11.5", site: "Bunker" },
			])
		expect(await get("dam-cup")).toMatchObject([
			{ season: 2026, good_guys: "12.5", bad_guys: "11.5", site: "Bunker" },
			{ season: 2025, good_guys: "10.0", bad_guys: "14.0", site: "Away" },
		])
	})
})
