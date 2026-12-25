import { eq } from "drizzle-orm"

import {
	authUser,
	contentTag,
	eventScore,
	eventScorecard,
	photo,
	photoTag,
	player,
	round,
	tournament,
	tournamentPoints,
	tournamentResult,
} from "../../src/database"

import { createTestApp, TestApp } from "./support/app"
import { closeTestDb, resetDb, testDb } from "./support/db"
import { createEvent, createUser, holeOf, TestUser } from "./support/factories"

describe("public site members' pages and photos", () => {
	let t: TestApp
	let user: TestUser
	let other: TestUser

	beforeAll(async () => {
		t = await createTestApp()
	})

	beforeEach(async () => {
		await resetDb()
		user = await createUser()
		other = await createUser()
	})

	afterAll(async () => {
		await t.close()
		await closeTestDb()
	})

	const get = async (path: string, as?: TestUser) => {
		const res = await t.http(as).get(path)
		expect(res.status).toBe(200)
		return res.body as unknown
	}
	const list = async (path: string, as?: TestUser) =>
		(await get(path, as)) as Record<string, unknown>[]
	const addPhoto = async (values: Partial<typeof photo.$inferInsert> = {}) => {
		const [{ insertId }] = await testDb()
			.insert(photo)
			.values({
				year: 2026,
				caption: "Opener",
				rawImage: "photos/2026/opener.png",
				createdBy: "Test",
				lastUpdate: "2026-03-08 16:00:00",
				...values,
			})
		return insertId
	}
	const addTournament = async (eventId: number, isNet: number, name: string) => {
		const [r] = await testDb()
			.insert(round)
			.values({ eventId, roundNumber: isNet + 1, roundDate: "2027-05-05", ggId: "r" })
		const [row] = await testDb()
			.insert(tournament)
			.values({ eventId, roundId: r.insertId, name, format: "Stroke", isNet, ggId: "t" })
		return row.insertId
	}
	const form = (more: Record<string, unknown> = {}) => ({
		first_name: "Pat",
		last_name: "Jones",
		email: user.email,
		ghin: "1234567",
		birth_date: "1970-02-03",
		phone_number: "612-555-0100",
		...more,
	})

	it("needs a sign-in", async () => {
		for (const path of ["player", "friends", "scores", "results", "points"]) {
			expect((await t.http().get(`/member/${path}`)).status).toBe(401)
		}
		expect((await t.http().get(`/member/players/${user.playerId}`)).status).toBe(401)
		expect((await t.http().put("/member/player").send(form())).status).toBe(401)
	})

	it("shows a member their own details, and others less", async () => {
		const pictureId = await addPhoto({ year: 0, rawImage: "photos/0/me.png" })
		await testDb()
			.update(player)
			.set({ profilePictureId: pictureId, birthDate: "1970-01-01", ghin: "7654321" })
			.where(eq(player.id, user.playerId))

		expect(await get("/member/player", user)).toEqual({
			id: user.playerId,
			first_name: user.firstName,
			last_name: user.lastName,
			email: user.email,
			phone_number: null,
			ghin: "7654321",
			tee: "Club",
			birth_date: "1970-01-01",
			profile_picture: {
				id: pictureId,
				year: 0,
				caption: "Opener",
				mobile_url: "https://media.test/photos/renditions/0/me.png/mobile.jpg",
				web_url: "https://media.test/photos/renditions/0/me.png/web.jpg",
				image_url: "https://media.test/photos/0/me.png",
			},
			is_member: true,
			last_season: null,
		})
		const profile = await get(`/member/players/${user.playerId}`, other)
		expect(profile).toMatchObject({ id: user.playerId, email: user.email, is_member: true })
		expect(profile).not.toHaveProperty("birth_date")
		expect(profile).not.toHaveProperty("ghin")
		expect((await t.http(other).get("/member/players/999999")).status).toBe(404)
	})

	it("saves a member's own details and keeps their sign-in in step", async () => {
		const res = await t
			.http(user)
			.put("/member/player")
			.send(form({ email: "new@example.com", id: other.playerId, is_member: false }))

		expect(res.status).toBe(200)
		expect(res.body).toMatchObject({ ...form({ email: "new@example.com" }), is_member: true })
		const [login] = await testDb().select().from(authUser).where(eq(authUser.id, user.id))
		expect(login).toMatchObject({
			email: "new@example.com",
			username: "new@example.com",
			firstName: "Pat",
		})
		expect(await get("/member/player", other)).toMatchObject({ email: other.email })
	})

	it("treats blank fields as none and refuses another player's email or GHIN", async () => {
		await testDb().update(player).set({ ghin: "1111111" }).where(eq(player.id, other.playerId))
		const save = (more: Record<string, unknown>) =>
			t.http(user).put("/member/player").send(form(more))

		expect((await save({ ghin: "", birth_date: "", phone_number: "" })).body).toMatchObject({
			ghin: null,
			birth_date: null,
			phone_number: null,
		})
		expect((await save({ email: other.email })).status).toBe(409)
		expect((await save({ ghin: "1111111" })).status).toBe(409)
		expect((await save({ email: "nope" })).status).toBe(400)
		expect((await save({ first_name: " " })).status).toBe(400)
	})

	it("adds and removes friends", async () => {
		const path = `/member/friends/${other.playerId}`
		expect((await t.http(user).post(path)).status).toBe(204)
		expect((await t.http(user).post(path)).status).toBe(204)
		expect(await get("/member/friends", user)).toEqual([
			{
				id: other.playerId,
				first_name: other.firstName,
				last_name: other.lastName,
				email: other.email,
				birth_date: null,
				is_member: true,
				last_season: null,
			},
		])
		expect(await get("/member/friends", other)).toEqual([])
		expect((await t.http(user).post("/member/friends/999999")).status).toBe(404)

		expect((await t.http(user).delete(path)).status).toBe(204)
		expect(await get("/member/friends", user)).toEqual([])
	})

	it("lists a member's own scorecards", async () => {
		const ev = await createEvent()
		const hole = await holeOf(ev.courseId)
		for (const p of [user, other]) {
			const [card] = await testDb().insert(eventScorecard).values({
				eventId: ev.id,
				playerId: p.playerId,
				courseId: ev.courseId,
				handicapIndex: "10.50",
				courseHandicap: 5,
			})
			await testDb()
				.insert(eventScore)
				.values([
					{ scorecardId: card.insertId, holeId: hole.id, score: 5, isNet: 0 },
					{ scorecardId: card.insertId, holeId: hole.id, score: 4, isNet: 1 },
				])
		}

		const scores = await list("/member/scores?season=2027", user)

		expect(scores).toHaveLength(1)
		expect(scores[0]).toMatchObject({
			event: ev.id,
			player: user.playerId,
			course: { id: ev.courseId, number_of_holes: 9 },
			tee: null,
			handicap_index: "10.50",
			course_handicap: 5,
			scores: [
				{ hole: { id: hole.id, course: ev.courseId, hole_number: 1, par: 4 }, score: 5 },
				{ score: 4, is_net: true },
			],
		})
		expect(await list("/member/scores", user)).toHaveLength(1)
		expect(await list("/member/scores?season=2026", user)).toEqual([])
	})

	it("lists a member's own results and points, and the season's leaders", async () => {
		const ev = await createEvent()
		const gross = await addTournament(ev.id, 0, "Gross")
		const net = await addTournament(ev.id, 1, "Net")
		const older = await createEvent({ season: 2026 })
		const oldGross = await addTournament(older.id, 0, "Old")
		await testDb()
			.insert(tournamentResult)
			.values([
				{ tournamentId: gross, playerId: user.playerId, position: 1, score: 70, amount: "12.50" },
				{ tournamentId: gross, playerId: other.playerId, position: 2, score: 71, amount: "5" },
			])
		const points = (tournamentId: number, p: TestUser, n: number) => ({
			tournamentId,
			playerId: p.playerId,
			position: 1,
			points: n,
			createDate: "2027-05-06 12:00:00",
		})
		await testDb()
			.insert(tournamentPoints)
			.values([
				points(gross, user, 10),
				points(gross, other, 30),
				points(net, user, 5),
				points(oldGross, user, 99),
			])

		expect(await get("/member/results?season=2027", user)).toMatchObject([
			{
				tournament: { id: gross, event: ev.id, name: "Gross", is_net: false },
				position: 1,
				amount: "12.50",
				payout_status: null,
			},
		])
		expect(await get("/member/points?season=2027", user)).toMatchObject([
			{ tournament: { is_net: false }, points: 10, create_date: "2027-05-06T12:00:00.000Z" },
			{ tournament: { is_net: true }, points: 5 },
		])
		expect(await list("/member/points", user)).toHaveLength(3)
		const leader = (p: TestUser, total: number) => ({
			id: p.playerId,
			first_name: p.firstName,
			last_name: p.lastName,
			total_points: total,
		})
		const top = "/public/top-points?season=2027"
		expect(await get(`${top}&category=gross`)).toEqual([leader(other, 30), leader(user, 10)])
		expect(await get(`${top}&category=gross&top=1`)).toEqual([leader(other, 30)])
		expect(await get(`${top}&category=net`)).toEqual([leader(user, 5)])
		expect((await t.http().get(`${top}&category=x`)).status).toBe(400)
	})

	it("pages the gallery and picks random photos, without profile pictures", async () => {
		await addPhoto({ year: 0, caption: "Profile" })
		for (let i = 10; i < 26; i++) await addPhoto({ caption: `Photo ${i}` })
		const tagged = await addPhoto({ year: 2025, caption: "Cup" })
		const [tag] = await testDb().insert(contentTag).values({ name: "Dam Cup 2025" })
		await testDb().insert(photoTag).values({ photoId: tagged, tagId: tag.insertId })
		type Gallery = { next: number | null; results: { id: number; caption: string }[] }

		const first = (await get("/public/photos")) as Gallery
		expect(first.next).toBe(2)
		expect(first.results).toHaveLength(15)
		expect(first.results[0]).toMatchObject({ caption: "Photo 10", year: 2026 })
		const second = (await get("/public/photos?page=2")) as Gallery
		expect(second.next).toBeNull()
		expect(second.results.map((p) => p.caption)).toEqual(["Photo 25", "Cup"])
		expect(await get("/public/photos?tags=dam cup")).toMatchObject({
			next: null,
			results: [{ id: tagged }],
		})

		const random = await list("/public/photos/random?take=3")
		expect(new Set(random.map((p) => p.id)).size).toBe(3)
		expect(await list("/public/photos/random?take=50")).toHaveLength(10)
		expect(await get("/public/photos/random?tag=Dam%20Cup")).toMatchObject([{ id: tagged }])
		expect(await get("/public/photos/random?tag=none")).toEqual([])
	})
})
