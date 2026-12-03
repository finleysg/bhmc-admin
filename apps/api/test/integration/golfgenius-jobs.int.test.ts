import { eq } from "drizzle-orm"

import { integrationLog, round } from "../../src/database"
import { ApiClient } from "../../src/golfgenius/api-client"
import { IntegrationLogRepository } from "../../src/golfgenius/integration-log.repository"
import { ProgressTracker } from "../../src/golfgenius/services/progress-tracker"
import { createTestApp, TestApp } from "./support/app"
import { closeTestDb, resetDb, testDb } from "./support/db"
import { createEvent, createUser, TestUser } from "./support/factories"

interface RunRow {
	runId: string
	actionName: string
	status: string
	isSuccessful: number
	progress: { status: string } | null
	details: string | null
	finishedAt: string | null
}

/** A tee sheet read that stays open until the test releases it. */
function deferredTeeSheet() {
	let release: (groups: unknown[]) => void = () => {}
	const promise = new Promise<unknown[]>((resolve) => (release = resolve))
	return { promise, release }
}

async function linkedEvent() {
	const evt = await createEvent({ ggId: "9001" })
	await testDb()
		.insert(round)
		.values({ eventId: evt.id, roundNumber: 1, roundDate: "2027-05-05", ggId: "9002" })
	return evt
}

describe("Golf Genius background jobs", () => {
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

	async function waitForFinish(runId: string): Promise<RunRow> {
		for (let i = 0; i < 50; i++) {
			const res = await t.http(admin).get(`/golfgenius/runs/${runId}`).expect(200)
			const run = res.body as RunRow
			if (run.status !== "running") return run
			await new Promise((resolve) => setTimeout(resolve, 20))
		}
		throw new Error("run never finished")
	}

	it("returns a run id at once, re-attaches a repeat start, and finishes the row", async () => {
		const evt = await linkedEvent()
		const teeSheet = deferredTeeSheet()
		apiClient.getRoundTeeSheet.mockReturnValue(teeSheet.promise)

		const started = await t.http(admin).post(`/golfgenius/events/${evt.id}/jobs/import-teesheet`)
		expect(started.status).toBe(201)
		const { runId } = started.body as { runId: string }

		// While it runs: the same job re-attaches, a different one is refused.
		const again = await t.http(admin).post(`/golfgenius/events/${evt.id}/jobs/import-teesheet`)
		expect(again.body).toEqual({ runId })
		await t.http(admin).post(`/golfgenius/events/${evt.id}/jobs/import-scores`).expect(409)

		const running = await t.http(admin).get(`/golfgenius/runs/${runId}`).expect(200)
		expect(running.body).toMatchObject({ runId, actionName: "Import Teesheet", status: "running" })

		teeSheet.release([])
		const run = await waitForFinish(runId)

		expect(run).toMatchObject({ status: "complete", isSuccessful: 1 })
		expect(run.finishedAt).not.toBeNull()
		expect(run.progress?.status).toBe("complete")

		// Finished rows still appear in the event's log for the admin.
		const logs = await t.http(admin).get(`/golfgenius/events/${evt.id}/logs`).expect(200)
		expect(logs.body).toEqual([expect.objectContaining({ runId, status: "complete" })])
	})

	it("finishes a failed job as an error with its message", async () => {
		const evt = await createEvent({ ggId: null })

		const started = await t.http(admin).post(`/golfgenius/events/${evt.id}/jobs/import-teesheet`)
		const run = await waitForFinish((started.body as { runId: string }).runId)

		expect(run).toMatchObject({ status: "error", isSuccessful: 0 })
		expect(run.details).toContain("does not have a Golf Genius ID")
	})

	it("refuses an unknown job and requires Event Admin", async () => {
		const evt = await linkedEvent()
		await t.http(admin).post(`/golfgenius/events/${evt.id}/jobs/delete-everything`).expect(404)

		const member = await createUser()
		await t.http(member).post(`/golfgenius/events/${evt.id}/jobs/import-teesheet`).expect(403)
	})

	it("logs one-step actions (sync event, close event) as finished", async () => {
		const evt = await linkedEvent()
		const logs = t.app.get(IntegrationLogRepository)

		const ok = await logs.createLogEntry({
			actionName: "Sync Event",
			actionDate: new Date(),
			eventId: evt.id,
			isSuccessful: 1,
		})
		const failed = await logs.createLogEntry({
			actionName: "Close Event",
			actionDate: new Date(),
			eventId: evt.id,
			isSuccessful: 0,
		})

		expect(ok).toMatchObject({ status: "complete", runId: null })
		expect(ok.finishedAt).not.toBeNull()
		expect(failed).toMatchObject({ status: "error" })
	})

	it("refuses a job whose run can't be recorded, without claiming the event", async () => {
		const missingEventId = 999_999

		await t
			.http(admin)
			.post(`/golfgenius/events/${missingEventId}/jobs/import-teesheet`)
			.expect(400)

		expect(t.app.get(ProgressTracker).getActiveRun(missingEventId)).toBeNull()
		expect(apiClient.getRoundTeeSheet).not.toHaveBeenCalled()
	})

	it("marks runs left running by a restart as interrupted", async () => {
		const evt = await linkedEvent()
		await testDb().insert(integrationLog).values({
			actionName: "Export Roster",
			actionDate: new Date(),
			eventId: evt.id,
			isSuccessful: 0,
			runId: "11111111-1111-1111-1111-111111111111",
			status: "running",
		})

		await t.app.get(ProgressTracker).onApplicationBootstrap()

		const [row] = await testDb()
			.select()
			.from(integrationLog)
			.where(eq(integrationLog.eventId, evt.id))
		expect(row).toMatchObject({ status: "error", isSuccessful: 0 })
		expect(row.details).toContain("Interrupted")
	})
})
