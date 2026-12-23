import { eq } from "drizzle-orm"

import type { EventCloseout } from "@repo/domain/types"

import { UnclosedAlertSource } from "../../src/closeout"
import { LibraryService } from "../../src/library"
import { PublicSiteService } from "../../src/public-site"
import {
	adminAuditEntry,
	adminSetting,
	champion,
	course,
	feeType,
	integrationLog,
	libraryPublication,
	lowScore,
	registrationFee,
	round,
	tournament,
	tournamentResult,
} from "../../src/database"
import { createTestApp, TestApp } from "./support/app"
import { closeTestDb, resetDb, testDb } from "./support/db"
import { createEvent, createRegistration, createUser, payFee, TestUser } from "./support/factories"

describe("results and closeout", () => {
	let t: TestApp
	let admin: TestUser

	beforeAll(async () => {
		t = await createTestApp({ overrides: [[PublicSiteService, { revalidate: jest.fn() }]] })
	})

	afterEach(() => t.app.get(LibraryService).textIndexingIdle())

	beforeEach(async () => {
		await resetDb()
		admin = await createUser({ roles: ["event-admin"] })
	})

	afterAll(async () => {
		await t.close()
		await closeTestDb()
	})

	/** A played weeknight with a stroke and a points tournament. */
	async function playedWeeknight(name = "Individual LG/LN") {
		const evt = await createEvent({ ggId: "9001", name, startDate: "2026-06-10", season: 2026 })
		const [r] = await testDb()
			.insert(round)
			.values({ eventId: evt.id, roundNumber: 1, roundDate: "2026-06-10", ggId: "9002" })
		const [stroke] = await testDb().insert(tournament).values({
			eventId: evt.id,
			roundId: r.insertId,
			name: "Net LG/LN - East",
			format: "stroke",
			isNet: 1,
			ggId: "9003",
		})
		await testDb().insert(tournament).values({
			eventId: evt.id,
			roundId: r.insertId,
			name: "Net Points - East",
			format: "points",
			isNet: 1,
			ggId: "9004",
		})
		return { evt, tournamentId: stroke.insertId }
	}

	async function result(tournamentId: number, player: TestUser, payoutStatus: string) {
		await testDb().insert(tournamentResult).values({
			tournamentId,
			playerId: player.playerId,
			position: 1,
			amount: "10.00",
			payoutStatus,
			payoutType: "Credit",
			payoutTo: "Individual",
		})
	}

	const statuses = async (tournamentId: number) =>
		(
			await testDb()
				.select({ s: tournamentResult.payoutStatus })
				.from(tournamentResult)
				.where(eq(tournamentResult.tournamentId, tournamentId))
		)
			.map((r) => r.s)
			.sort()

	it("lists the imports that apply, marked from the integration log", async () => {
		const { evt } = await playedWeeknight()
		await testDb()
			.insert(integrationLog)
			.values({
				actionName: "Import Scores",
				actionDate: new Date("2026-06-11T02:00:00Z"),
				details: JSON.stringify({ totalProcessed: 40, errors: [] }),
				eventId: evt.id,
				isSuccessful: 1,
				status: "complete",
			})

		const res = await t.http(admin).get(`/events/${evt.id}/closeout`).expect(200)
		const body = res.body as EventCloseout

		expect(body.applies).toBe(true)
		expect(body.closed).toBe(false)
		expect(body.steps.map((s) => [s.key, s.state])).toEqual([
			["import-scores", "done"],
			["import-points", "todo"],
			["import-results", "todo"],
			["import-low-scores", "todo"],
			["import-champions", "todo"],
			["close", "todo"],
		])
	})

	it("judges freshness by when runs finished, not when they started", async () => {
		const { evt } = await playedWeeknight()
		// Champions were imported while a results job, started earlier, was still running.
		await testDb()
			.insert(integrationLog)
			.values([
				{
					actionName: "Import Results",
					actionDate: new Date("2026-06-11T02:00:00Z"),
					finishedAt: new Date("2026-06-11T02:10:00Z"),
					runId: "run-1",
					eventId: evt.id,
					isSuccessful: 1,
					status: "complete",
				},
				{
					actionName: "Import Champions",
					actionDate: new Date("2026-06-11T02:05:00Z"),
					eventId: evt.id,
					isSuccessful: 1,
					status: "complete",
				},
			])

		const res = await t.http(admin).get(`/events/${evt.id}/closeout`).expect(200)
		const steps = (res.body as EventCloseout).steps
		expect(steps.find((s) => s.key === "import-results")?.doneAt).toBe("2026-06-11T02:10:00.000Z")
		expect(steps.find((s) => s.key === "import-champions")?.state).toBe("stale")
	})

	it("warns when skins pay out more than the skins fees collected", async () => {
		const { evt, tournamentId } = await playedWeeknight()
		const pat = await createUser()
		await result(tournamentId, pat, "Pending")
		await testDb()
			.update(tournament)
			.set({ format: "skins" })
			.where(eq(tournament.id, tournamentId))
		await testDb().update(feeType).set({ name: "Skins" })
		const { slotIds } = await createRegistration(evt.id, [pat])
		await payFee(evt.id, pat, slotIds[0], { amount: "5.00" })
		const warnings = async () => {
			const res = await t.http(admin).get(`/events/${evt.id}/closeout`).expect(200)
			return (res.body as EventCloseout).steps.find((s) => s.key === "import-results")?.warnings
		}

		expect(await warnings()).toEqual([expect.stringContaining("$10.00, but players paid $5.00")])
		await testDb().update(registrationFee).set({ amount: "10.00" })
		expect(await warnings()).toEqual([])
	})

	it("leaves out scores and low scores for a scramble", async () => {
		const { evt } = await playedWeeknight("4 Man Scramble")
		const res = await t.http(admin).get(`/events/${evt.id}/closeout`).expect(200)
		expect((res.body as EventCloseout).steps.map((s) => s.key)).toEqual([
			"import-points",
			"import-results",
			"import-champions",
			"close",
		])
	})

	it("closes the event: confirms Pending payouts only, audits, and logs it", async () => {
		const { evt, tournamentId } = await playedWeeknight()
		const [a, b] = [await createUser(), await createUser()]
		await result(tournamentId, a, "Pending")
		await result(tournamentId, b, "Posted")

		const res = await t.http(admin).post(`/events/${evt.id}/close`).expect(201)
		const body = res.body as EventCloseout

		expect(body.closed).toBe(true)
		expect(await statuses(tournamentId)).toEqual(["Confirmed", "Posted"])
		const audits = await testDb().select().from(adminAuditEntry)
		expect(audits).toEqual([
			expect.objectContaining({
				operation: "event.close",
				entityType: "event",
				entityId: evt.id,
				eventId: evt.id,
				changes: { pendingPayouts: { before: 1, after: 0 } },
			}),
		])
		const logs = await testDb()
			.select()
			.from(integrationLog)
			.where(eq(integrationLog.eventId, evt.id))
		expect(logs).toEqual([
			expect.objectContaining({ actionName: "Close Event", status: "complete" }),
		])
	})

	it("shows the close stale when results are imported after it", async () => {
		const { evt, tournamentId } = await playedWeeknight()
		await t.http(admin).post(`/events/${evt.id}/close`).expect(201)
		await result(tournamentId, await createUser(), "Pending")

		const res = await t.http(admin).get(`/events/${evt.id}/closeout`).expect(200)
		const body = res.body as EventCloseout
		expect(body.closed).toBe(false)
		expect(body.steps.find((s) => s.key === "close")?.state).toBe("stale")
	})

	it("refuses to close an event with no tournaments, and logs the failure", async () => {
		const evt = await createEvent()

		await t.http(admin).post(`/events/${evt.id}/close`).expect(400)

		const res = await t.http(admin).get(`/events/${evt.id}/closeout`).expect(200)
		const close = (res.body as EventCloseout).steps.find((s) => s.key === "close")
		expect(close?.state).toBe("todo")
		expect(close?.failed?.message).toContain("no tournaments")
	})

	describe("results not closed alert", () => {
		const DAY = 86_400_000
		const daysAgo = (n: number) => new Date(Date.now() - n * DAY)

		async function resultsImported(eventId: number, at: Date) {
			await testDb()
				.insert(integrationLog)
				.values({
					actionName: "Import Results",
					actionDate: at,
					finishedAt: at,
					runId: `run-${eventId}-${at.getTime()}`,
					eventId,
					isSuccessful: 1,
					status: "complete",
				})
		}

		it("alerts Event Admins about an event not closed days after its results", async () => {
			const { evt } = await playedWeeknight()
			await resultsImported(evt.id, daysAgo(4))

			const alerts = await t.app.get(UnclosedAlertSource).findings(new Date())

			expect(alerts).toEqual([
				expect.objectContaining({
					source: "Results not closed",
					title: expect.stringContaining("more than 3 days ago") as string,
					recipients: [{ role: "event-admin" }],
				}),
			])
		})

		it("waits the configured days, and leaves closed events alone", async () => {
			const { evt: recent } = await playedWeeknight()
			await resultsImported(recent.id, daysAgo(1))
			const { evt: closed } = await playedWeeknight("3 Ball Fivesome")
			await resultsImported(closed.id, daysAgo(10))
			await t.http(admin).post(`/events/${closed.id}/close`).expect(201)

			expect(await t.app.get(UnclosedAlertSource).findings(new Date())).toEqual([])
		})

		it("alerts again when results are imported after the close, to the configured recipients", async () => {
			const { evt, tournamentId } = await playedWeeknight()
			await t.http(admin).post(`/events/${evt.id}/close`).expect(201)
			await result(tournamentId, await createUser(), "Pending")
			await resultsImported(evt.id, daysAgo(5))
			await testDb()
				.insert(adminSetting)
				.values({
					key: "closeout.unclosedAlertRecipients",
					value: ["treasurer@example.com"],
					updatedAt: "2026-12-01 00:00:00",
					updatedById: admin.id,
				})

			const alerts = await t.app.get(UnclosedAlertSource).findings(new Date())

			expect(alerts).toEqual([
				expect.objectContaining({
					title: expect.stringContaining("imported again after it was closed") as string,
					recipients: [{ email: "treasurer@example.com" }],
				}),
			])
		})
	})

	it("logs Import Low Scores and Import Champions for the checklist", async () => {
		const { evt } = await playedWeeknight()

		await t.http(admin).post(`/golfgenius/events/${evt.id}/import-low-scores`).expect(201)
		await t.http(admin).post(`/golfgenius/events/${evt.id}/import-champions`).expect(201)

		const res = await t.http(admin).get(`/events/${evt.id}/closeout`).expect(200)
		const states = Object.fromEntries(
			(res.body as EventCloseout).steps.map((s) => [s.key, s.state]),
		)
		expect(states).toMatchObject({ "import-low-scores": "done", "import-champions": "done" })
	})

	it("lists a season's low scores and an event's champions with player names", async () => {
		const { evt } = await playedWeeknight()
		const pat = await createUser()
		await testDb()
			.insert(lowScore)
			.values({ season: 2026, courseName: "East", score: 33, playerId: pat.playerId, isNet: 0 })
		await testDb().insert(champion).values({
			season: 2026,
			eventName: "Net LG/LN - East",
			flight: "A",
			score: 30,
			playerId: pat.playerId,
			isNet: 1,
			eventId: evt.id,
		})
		const name = `${pat.firstName} ${pat.lastName}`

		const lows = await t.http(admin).get("/seasons/2026/low-scores").expect(200)
		expect(lows.body).toEqual([
			expect.objectContaining({ courseName: "East", isNet: false, score: 33, playerName: name }),
		])
		const champs = await t.http(admin).get(`/champions?eventId=${evt.id}`).expect(200)
		expect(champs.body).toEqual([
			expect.objectContaining({ eventName: "Net LG/LN - East", flight: "A", playerName: name }),
		])
		await t.http(admin).get("/champions").expect(400)
	})

	describe("results PDF", () => {
		/** A weeknight on the East course, with a result to show. */
		async function individualWeeknight() {
			const { evt, tournamentId } = await playedWeeknight()
			await testDb().update(course).set({ name: "East" }).where(eq(course.id, evt.courseId))
			await result(tournamentId, await createUser(), "Pending")
			return evt
		}

		it("previews the PDF, posts it as the event's Results document, and marks the step done", async () => {
			const evt = await individualWeeknight()

			const preview = await t
				.http(admin)
				.get(`/events/${evt.id}/results-pdf`)
				.buffer(true)
				.parse((res, done) => {
					const chunks: Buffer[] = []
					res.on("data", (c: Buffer) => chunks.push(c))
					res.on("end", () => done(null, Buffer.concat(chunks)))
				})
				.expect(200)
			expect(preview.headers["content-type"]).toBe("application/pdf")
			expect((preview.body as Buffer).subarray(0, 4).toString()).toBe("%PDF")

			const before = await t.http(admin).get(`/events/${evt.id}/closeout`).expect(200)
			const step = (body: unknown) =>
				(body as EventCloseout).steps.find((s) => s.key === "post-results")?.state
			expect(step(before.body)).toBe("todo")

			const posted = await t.http(admin).post(`/events/${evt.id}/results-pdf`).expect(201)
			expect(posted.body).toMatchObject({ documentType: "R", title: "Results" })
			expect(await testDb().select().from(libraryPublication)).toEqual([
				expect.objectContaining({ eventId: evt.id, documentType: "R" }),
			])

			const after = await t.http(admin).get(`/events/${evt.id}/closeout`).expect(200)
			expect(step(after.body)).toBe("done")
		})

		it("isn't offered for an event whose tournaments don't name its courses", async () => {
			const { evt } = await playedWeeknight()

			const res = await t.http(admin).get(`/events/${evt.id}/results-pdf`).expect(400)
			expect((res.body as { message: string }).message).toContain("don't name one")
			const closeout = await t.http(admin).get(`/events/${evt.id}/closeout`).expect(200)
			expect((closeout.body as EventCloseout).steps.map((s) => s.key)).not.toContain("post-results")
		})
	})

	it("requires Event Admin", async () => {
		const { evt } = await playedWeeknight()
		const member = await createUser()
		await t.http(member).get(`/events/${evt.id}/closeout`).expect(403)
		await t.http(member).post(`/events/${evt.id}/close`).expect(403)
	})
})
