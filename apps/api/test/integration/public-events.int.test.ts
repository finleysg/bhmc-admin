import { eq } from "drizzle-orm"

import {
	contentTag,
	eventFee,
	eventPairing,
	eventSession,
	eventSessionFee,
	player,
	registration,
	round,
	tee,
} from "../../src/database"

import { createTestApp, TestApp } from "./support/app"
import { closeTestDb, resetDb, testDb } from "./support/db"
import {
	createEvent,
	createRegistration,
	createStart,
	createUser,
	holeOf,
	payFee,
	placeGroup,
	TestUser,
} from "./support/factories"

describe("public events", () => {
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
		await testDb()
			.update(player)
			.set({ phoneNumber: "612-555-0100", birthDate: "1970-01-01" })
			.where(eq(player.id, user.playerId))
	})

	afterAll(async () => {
		await t.close()
		await closeTestDb()
	})

	const get = async (path: string, as?: TestUser) => {
		const res = await t.http(as).get(path)
		expect(res.status).toBe(200)
		return res.body as Record<string, unknown>[]
	}
	const name = (u: TestUser) => ({
		id: u.playerId,
		first_name: u.firstName,
		last_name: u.lastName,
	})
	/** A MySQL datetime some hours from now. */
	const inHours = (hours: number) =>
		new Date(Date.now() + hours * 3_600_000).toISOString().slice(0, 19).replace("T", " ")

	it("describes an event with its courses, fees, and sessions", async () => {
		const [tag] = await testDb().insert(contentTag).values({ name: "Majors" })
		const ev = await createEvent({
			signupStart: "2027-04-01 17:00:00",
			signupEnd: "2027-05-01 17:00:00",
			defaultTagId: tag.insertId,
		})
		const [fee] = await testDb().select().from(eventFee).where(eq(eventFee.eventId, ev.id))
		const [session] = await testDb()
			.insert(eventSession)
			.values({ eventId: ev.id, name: "Morning", registrationLimit: 40, displayOrder: 1 })
		await testDb()
			.insert(eventSessionFee)
			.values({ sessionId: session.insertId, eventFeeId: fee.id, amount: "20.00" })
		const hole = await holeOf(ev.courseId)

		const [body] = await get("/public/events")

		expect(body).toMatchObject({
			id: ev.id,
			name: ev.name,
			event_type: "N",
			start_date: "2027-05-05",
			can_choose: true,
			ghin_required: false,
			registration_type: "M",
			priority_signup_start: null,
			signup_start: "2027-04-01T17:00:00.000Z",
			default_tag: "Majors",
			courses: [
				{
					id: ev.courseId,
					number_of_holes: 9,
					holes: [{ id: hole.id, course: ev.courseId, hole_number: 1, par: 4 }],
					tees: [{ course: ev.courseId, name: "Club", gg_id: null, color: null }],
				},
			],
			fees: [
				{
					id: fee.id,
					event: ev.id,
					fee_type: { id: fee.feeTypeId, code: "GF", restriction: "None" },
					amount: "15.00",
					is_required: true,
					override_amount: null,
				},
			],
			sessions: [
				{
					id: session.insertId,
					event: ev.id,
					name: "Morning",
					registration_limit: 40,
					fee_overrides: [{ session: session.insertId, event_fee: fee.id, amount: "20.00" }],
				},
			],
		})
		expect(body).not.toHaveProperty("gg_id")
	})

	it("filters events by season, year, and month, by start date", async () => {
		await createEvent({ name: "June", startDate: "2027-06-02" })
		await createEvent({ name: "May", startDate: "2027-05-05" })
		await createEvent({ name: "Next season", startDate: "2027-12-01", season: 2028 })
		const names = async (query: string) => (await get(`/public/events${query}`)).map((e) => e.name)

		expect(await names("")).toEqual(["May", "June", "Next season"])
		expect(await names("?season=2027")).toEqual(["May", "June"])
		expect(await names("?season=0")).toHaveLength(3)
		expect(await names("?year=2027&month=6")).toEqual(["June"])
		expect(await names("?year=2026")).toEqual([])
		expect((await t.http().get("/public/events?season=x")).status).toBe(400)
	})

	it("says where sign-ups stand", async () => {
		const add = (
			label: string,
			priority: number | null,
			start: number | null,
			end: number | null,
		) =>
			createEvent({
				name: label,
				prioritySignupStart: priority === null ? null : inHours(priority),
				signupStart: start === null ? null : inHours(start),
				signupEnd: end === null ? null : inHours(end),
			})
		await add("future", 1, 2, 3)
		await add("priority", -1, 1, 2)
		await add("registration", -2, -1, 1)
		await add("past", -3, -2, -1)
		await createEvent({ name: "n/a", registrationType: "N" })

		const events = await get("/public/events")

		expect(events).toHaveLength(5)
		for (const e of events) expect(e.registration_window).toBe(e.name)

		await add("No dates", null, null, null)
		expect(await get("/public/events")).toContainEqual(
			expect.objectContaining({ name: "No dates", registration_window: "past" }),
		)
	})

	it("shows anyone the tee sheet and sign-up list, with names only", async () => {
		const ev = await createEvent()
		const hole = await holeOf(ev.courseId)
		const reg = await createRegistration(ev.id, [user, other])
		await placeGroup(reg.id, ev.courseId, hole.id, 0)
		await testDb()
			.update(registration)
			.set({ notes: "Private request", createdDate: "2027-04-01 17:00:00" })
			.where(eq(registration.id, reg.id))
		const [open] = await createStart(ev.id, hole.id, 1, 1)
		const elsewhere = await createEvent()
		await createRegistration(elsewhere.id, [user])
		const slot = (id: number, position: number, u: TestUser) => ({
			id,
			event: ev.id,
			hole: hole.id,
			registration: reg.id,
			session: null,
			starting_order: 0,
			slot: position,
			status: "R",
			player: name(u),
		})
		const slots = [slot(reg.slotIds[0], 0, user), slot(reg.slotIds[1], 1, other)]

		const sheet = await get(`/public/registration-slots?event_id=${ev.id}`)
		expect(sheet).toHaveLength(3)
		expect(sheet).toEqual(expect.arrayContaining(slots))
		expect(sheet.find((s) => s.id === open)).toMatchObject({
			registration: null,
			starting_order: 1,
			status: "A",
			player: null,
		})
		expect(await get(`/public/registrations?event_id=${ev.id}`)).toEqual([
			{
				id: reg.id,
				event: ev.id,
				course: ev.courseId,
				signed_up_by: "Test " + user.lastName,
				created_date: "2027-04-01T17:00:00.000Z",
				slots,
			},
		])
		expect((await t.http().get("/public/registration-slots")).status).toBe(400)
		expect((await t.http().get("/public/registrations")).status).toBe(400)
	})

	it("gives a member their own registration, with its fees", async () => {
		const ev = await createEvent()
		const reg = await createRegistration(ev.id, [user, other])
		await payFee(ev.id, user, reg.slotIds[0])
		const outsider = await createUser()
		const path = `/registration?event_id=${ev.id}`

		for (const member of [user, other]) {
			expect(await get(path, member)).toMatchObject({
				registration: {
					id: reg.id,
					eventId: ev.id,
					slots: [
						{ status: "R", player: { id: user.playerId }, fees: [{ isPaid: true }] },
						{ status: "R", player: { id: other.playerId }, fees: [] },
					],
				},
			})
		}
		expect(await get(path, outsider)).toEqual({ registration: null })
		expect((await t.http().get(path)).status).toBe(401)
	})

	it("lists the events a member is signed up for", async () => {
		const [a, b] = [await createEvent(), await createEvent({ season: 2028 })]
		await createEvent()
		await createRegistration(a.id, [user])
		await createRegistration(b.id, [user, other])

		expect(await get("/member/events", user)).toEqual([a.id, b.id])
		expect(await get("/member/events?season=2027", user)).toEqual([a.id])
		expect(await get("/member/events", other)).toEqual([b.id])
		expect((await t.http().get("/member/events")).status).toBe(401)
	})

	it("gives a member their own tee times", async () => {
		const ev = await createEvent()
		const hole = await holeOf(ev.courseId)
		const [courseTee] = await testDb().select().from(tee).where(eq(tee.courseId, ev.courseId))
		const pair = async (roundNumber: number, playerId: number, groupGgid: string) => {
			const [row] = await testDb()
				.insert(round)
				.values({
					eventId: ev.id,
					roundNumber,
					roundDate: `2027-05-0${roundNumber}`,
					ggId: `r${roundNumber}`,
				})
			await testDb().insert(eventPairing).values({
				eventId: ev.id,
				roundId: row.insertId,
				playerId,
				courseId: ev.courseId,
				teeId: courseTee.id,
				holeId: hole.id,
				teeTime: "8:00 AM",
				groupGgid,
				pairingGroupId: "g",
			})
		}
		await pair(2, user.playerId, "B")
		await pair(1, user.playerId, "A")
		await pair(3, other.playerId, "C")

		const mine = await get(`/member/events/${ev.id}/pairings`, user)

		expect(mine.map((p) => p.group_ggid)).toEqual(["A", "B"])
		expect(mine[0]).toMatchObject({
			round_number: 1,
			round_date: "2027-05-01",
			hole_number: 1,
			tee_time: "8:00 AM",
		})
		expect((await t.http().get(`/member/events/${ev.id}/pairings`)).status).toBe(401)
	})
})
