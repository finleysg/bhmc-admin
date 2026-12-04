import { eq } from "drizzle-orm"

import { clubWallClock } from "@repo/domain/functions"
import type { EventPreparation } from "@repo/domain/types"

import {
	document,
	eventFee,
	eventPairing,
	hole,
	integrationLog,
	payment,
	registration,
	registrationFee,
	registrationChangeLog,
	round,
	tee,
	toDbString,
	tournament,
} from "../../src/database"
import { ApiClient } from "../../src/golfgenius/api-client"
import { PlayAlertSource } from "../../src/readiness"
import { createTestApp, TestApp } from "./support/app"
import { closeTestDb, resetDb, testDb } from "./support/db"
import { createEvent, createRegistration, createUser, TestUser } from "./support/factories"

const HOUR = 3_600_000
const ago = (hours: number) => new Date(Date.now() - hours * HOUR)

describe("pre-event preparation", () => {
	let t: TestApp
	let admin: TestUser
	const apiClient = { getRoundTeeSheet: jest.fn() }

	beforeAll(async () => {
		t = await createTestApp({ overrides: [[ApiClient, apiClient]] })
	})

	beforeEach(async () => {
		await resetDb()
		apiClient.getRoundTeeSheet.mockReset()
		admin = await createUser({ roles: ["event-admin"] })
	})

	afterAll(async () => {
		await t.close()
		await closeTestDb()
	})

	/** A weeknight whose registration opened two days ago, played in a week, linked to Golf Genius. */
	async function linkedWeeknight() {
		const playDate = new Date(Date.now() + 7 * 24 * HOUR).toISOString().slice(0, 10)
		const evt = await createEvent({
			ggId: "9001",
			startDate: playDate,
			season: Number(playDate.slice(0, 4)),
			signupStart: toDbString(ago(48)),
		})
		const [r] = await testDb()
			.insert(round)
			.values({ eventId: evt.id, roundNumber: 1, roundDate: playDate, ggId: "9002" })
		await testDb().insert(tournament).values({
			eventId: evt.id,
			roundId: r.insertId,
			name: "Net",
			format: "stroke",
			isNet: 1,
			ggId: "9003",
		})
		await logRun(evt.id, "Sync Event", ago(40))
		return { evt, roundId: r.insertId }
	}

	/** Registered before the roster was synced, as in real life. */
	async function register(eventId: number, players: TestUser[]) {
		const reg = await createRegistration(eventId, players)
		await testDb()
			.update(registration)
			.set({ createdDate: toDbString(ago(47)) })
			.where(eq(registration.id, reg.id))
		return reg
	}

	async function logRun(eventId: number, actionName: string, at: Date, details = "{}") {
		await testDb().insert(integrationLog).values({
			eventId,
			actionName,
			actionDate: at,
			details,
			isSuccessful: 1,
			status: "complete",
			finishedAt: at,
		})
	}

	async function pair(
		eventId: number,
		roundId: number,
		courseId: number,
		p: TestUser,
		group: string,
	) {
		const [h] = await testDb().select().from(hole).where(eq(hole.courseId, courseId))
		const [tt] = await testDb().select().from(tee).where(eq(tee.courseId, courseId))
		await testDb().insert(eventPairing).values({
			eventId,
			roundId,
			playerId: p.playerId,
			courseId,
			teeId: tt.id,
			holeId: h.id,
			teeTime: "2:00 PM",
			groupGgid: group,
			pairingGroupId: "pg1",
		})
	}

	async function post(eventId: number, type: "T" | "L", at: Date) {
		await testDb()
			.insert(document)
			.values({
				eventId,
				title: type === "T" ? "Teesheet" : "East Flights",
				documentType: type,
				createdBy: "test",
				lastUpdate: toDbString(at),
				year: 2027,
			})
	}

	async function preparation(eventId: number, live = false): Promise<EventPreparation> {
		const res = await t
			.http(admin)
			.get(`/events/${eventId}/preparation${live ? "?live=true" : ""}`)
			.expect(200)
		return res.body as EventPreparation
	}

	const codes = (p: EventPreparation) => p.readiness.findings.map((f) => f.code)
	const state = (p: EventPreparation, key: string) => p.steps.find((s) => s.key === key)?.state

	it("walks an event from linked to ready to play", async () => {
		const { evt, roundId } = await linkedWeeknight()
		const [pat, lee] = [await createUser(), await createUser()]
		await register(evt.id, [pat, lee])

		let prep = await preparation(evt.id)
		expect(prep.applies).toBe(true)
		expect(prep.readiness).toMatchObject({ milestone: "play", level: "red" })
		expect(state(prep, "link")).toBe("done")
		expect(codes(prep)).toEqual([
			"play-roster-not-synced",
			"play-teesheet-not-imported",
			"play-teesheet-document-missing",
			"play-flights-document-missing",
		])

		await logRun(evt.id, "Export Roster", ago(30))
		await pair(evt.id, roundId, evt.courseId, pat, "AAA111")
		await pair(evt.id, roundId, evt.courseId, lee, "AAA111")
		await logRun(evt.id, "Import Teesheet", ago(20), '{"errors":[]}')
		await post(evt.id, "T", ago(19))
		await post(evt.id, "L", ago(19))

		prep = await preparation(evt.id)
		expect(prep.readiness.level).toBe("green")
		expect(prep.steps.map((s) => s.state)).toEqual(["done", "done", "done", "done", "done"])
	})

	it("warns about a late drop and a skins sign-up after the roster sync", async () => {
		const { evt, roundId } = await linkedWeeknight()
		const pat = await createUser()
		const reg = await register(evt.id, [pat])
		await logRun(evt.id, "Export Roster", ago(30))
		await pair(evt.id, roundId, evt.courseId, pat, "AAA111")
		await logRun(evt.id, "Import Teesheet", ago(20), '{"errors":[]}')
		await post(evt.id, "T", ago(19))
		await post(evt.id, "L", ago(19))

		for (const action of ["drop", "update_fees", "update_notes"]) {
			await testDb()
				.insert(registrationChangeLog)
				.values({
					eventId: evt.id,
					registrationId: reg.id,
					action,
					actorId: admin.id,
					isAdmin: 1,
					details: {},
					createdDate: toDbString(ago(2)),
				})
		}

		const prep = await preparation(evt.id)

		const roster = prep.readiness.findings.find((f) => f.code === "play-roster-changed")
		expect(roster?.what).toContain("1 drop, 1 fee change (such as skins)")
		expect(codes(prep)).toContain("play-teesheet-registrations-changed")
		expect(prep.readiness.level).toBe("yellow")
		expect(state(prep, "sync-roster")).toBe("stale")
	})

	it("counts a player who signs up after the roster sync", async () => {
		const { evt } = await linkedWeeknight()
		await register(evt.id, [await createUser()])
		await logRun(evt.id, "Export Roster", ago(30))
		await createRegistration(evt.id, [await createUser()])

		const roster = (await preparation(evt.id)).readiness.findings.find(
			(f) => f.code === "play-roster-changed",
		)

		expect(roster?.what).toContain("1 move or add")
	})

	it("counts players whose payment was confirmed after the roster sync", async () => {
		const { evt } = await linkedWeeknight()
		const pat = await createUser()
		// Signed up before the sync, but still awaiting payment when it ran...
		const reg = await register(evt.id, [pat])
		await logRun(evt.id, "Export Roster", ago(30))
		// ...and confirmed afterwards.
		const [pay] = await testDb()
			.insert(payment)
			.values({
				paymentCode: "pi_test",
				confirmed: 1,
				eventId: evt.id,
				userId: pat.id,
				paymentAmount: "15.00",
				transactionFee: "0.74",
				paymentDate: toDbString(ago(31)),
				confirmDate: toDbString(ago(2)),
			})
		const [fees] = await testDb().select().from(eventFee).where(eq(eventFee.eventId, evt.id))
		await testDb().insert(registrationFee).values({
			eventFeeId: fees.id,
			paymentId: pay.insertId,
			registrationSlotId: reg.slotIds[0],
			isPaid: 1,
			amount: "15.00",
		})

		const roster = (await preparation(evt.id)).readiness.findings.find(
			(f) => f.code === "play-roster-changed",
		)

		expect(roster?.what).toContain("1 move or add")
	})

	it("calls out groups changed in Golf Genius, only when asked to read it", async () => {
		const { evt, roundId } = await linkedWeeknight()
		const [pat, lee] = [await createUser(), await createUser()]
		await register(evt.id, [pat, lee])
		await logRun(evt.id, "Export Roster", ago(30))
		await pair(evt.id, roundId, evt.courseId, pat, "AAA111")
		await pair(evt.id, roundId, evt.courseId, lee, "AAA111")
		await logRun(evt.id, "Import Teesheet", ago(20), '{"errors":[]}')
		await post(evt.id, "T", ago(19))
		await post(evt.id, "L", ago(19))
		// In Golf Genius, Lee moved to another group.
		apiClient.getRoundTeeSheet.mockResolvedValue([
			{
				foursome_ggid: "AAA111",
				tee_time: "2:00 PM",
				players: [{ name: "x", custom_fields: { bhmc_player_id: String(pat.playerId) } }],
			},
			{
				foursome_ggid: "BBB222",
				tee_time: "2:09 PM",
				players: [{ name: "x", custom_fields: { bhmc_player_id: String(lee.playerId) } }],
			},
		])

		expect(codes(await preparation(evt.id))).toEqual([])
		expect(apiClient.getRoundTeeSheet).not.toHaveBeenCalled()

		const live = await preparation(evt.id, true)
		const differs = live.readiness.findings.find((f) => f.code === "play-teesheet-differs")
		expect(differs?.what).toContain(`moved: ${lee.firstName} ${lee.lastName}`)

		// Dismissing it leaves it shown but accepted.
		const res = await t
			.http(admin)
			.post(`/events/${evt.id}/readiness/dismissals`)
			.send({ code: "play-teesheet-differs" })
			.expect(201)
		expect(res.body).toMatchObject({ milestone: "play", level: "green" })
	})

	it("emails Event Admins about blocking findings for events played within the lead time", async () => {
		// Tomorrow on the club's calendar (a UTC date runs a day ahead in the evening).
		const tomorrow = clubWallClock(new Date(Date.now() + 24 * HOUR).toISOString()).date
		const soon = await createEvent({
			name: "Tomorrow's Weeknight",
			ggId: "9001",
			startDate: tomorrow,
			season: Number(tomorrow.slice(0, 4)),
			signupStart: toDbString(ago(48)),
		})
		await testDb()
			.insert(round)
			.values({ eventId: soon.id, roundNumber: 1, roundDate: tomorrow, ggId: "9002" })
		await linkedWeeknight() // played in a week: outside the 1-day lead time

		const alerts = await t.app.get(PlayAlertSource).findings(new Date())

		expect(alerts.map((a) => a.title)).toEqual([
			expect.stringContaining("Tomorrow's Weeknight"),
			expect.stringContaining("Tomorrow's Weeknight"),
			expect.stringContaining("Tomorrow's Weeknight"),
		])
		expect(alerts[0]).toMatchObject({
			source: "Ready to Play",
			recipients: [{ role: "event-admin" }],
		})
	})

	it("doesn't apply before registration opens", async () => {
		const evt = await createEvent({
			ggId: "9001",
			signupStart: toDbString(new Date(Date.now() + 48 * HOUR)),
		})

		const prep = await preparation(evt.id)

		expect(prep.applies).toBe(false)
		expect(prep.readiness.findings).toEqual([])
	})
})
