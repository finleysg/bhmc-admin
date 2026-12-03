import { IntegrationLogRepository } from "../../integration-log.repository"
import { ProgressTracker } from "../progress-tracker"

function createTracker() {
	const repo = {
		createRun: jest.fn().mockResolvedValue(undefined),
		updateRunProgress: jest.fn().mockResolvedValue(undefined),
		finishRun: jest.fn().mockResolvedValue(undefined),
		interruptRunning: jest.fn().mockResolvedValue(0),
	}
	const tracker = new ProgressTracker(repo as unknown as IntegrationLogRepository, {
		progressWriteMs: 1000,
		resultCleanupMs: 60_000,
	})
	return { tracker, repo }
}

const progress = (processedPlayers: number) => ({
	totalPlayers: 10,
	processedPlayers,
	status: "processing" as const,
	message: `Player ${processedPlayers}`,
})

describe("ProgressTracker", () => {
	beforeEach(() => jest.useFakeTimers())
	afterEach(() => jest.useRealTimers())

	it("writes a running row when a job starts and returns its run id", async () => {
		const { tracker, repo } = createTracker()

		const runId = await tracker.startTracking(7, 0, "Export Roster")
		await Promise.resolve()

		expect(runId).toMatch(/^[0-9a-f-]{36}$/)
		expect(repo.createRun).toHaveBeenCalledWith(
			7,
			"Export Roster",
			runId,
			expect.objectContaining({ status: "processing" }),
		)
		expect(tracker.getActiveRun(7)).toEqual({ runId, actionName: "Export Roster" })
	})

	it("refuses a second job for the same event while one runs", async () => {
		const { tracker } = createTracker()
		await tracker.startTracking(7, 0, "Export Roster")

		await expect(tracker.startTracking(7, 0, "Import Teesheet")).rejects.toThrow(
			/already in progress/,
		)
	})

	it("writes progress at most once per interval, keeping the latest", async () => {
		const { tracker, repo } = createTracker()
		const runId = await tracker.startTracking(7, 10, "Export Roster")

		tracker.emitProgress(7, progress(1))
		tracker.emitProgress(7, progress(2))
		tracker.emitProgress(7, progress(3))
		expect(repo.updateRunProgress).not.toHaveBeenCalled()

		await jest.advanceTimersByTimeAsync(1000)

		expect(repo.updateRunProgress).toHaveBeenCalledTimes(1)
		expect(repo.updateRunProgress).toHaveBeenCalledWith(runId, progress(3))
	})

	it("finishes the row and frees the event, with no progress write after it", async () => {
		const { tracker, repo } = createTracker()
		const runId = await tracker.startTracking(7, 10, "Export Roster")
		tracker.emitProgress(7, progress(1))

		await tracker.completeExport(7, {
			eventId: 7,
			totalPlayers: 10,
			created: 10,
			updated: 0,
			removed: 0,
			skipped: 0,
			errors: [],
		})
		await jest.advanceTimersByTimeAsync(5000)

		expect(repo.finishRun).toHaveBeenCalledWith(
			runId,
			expect.objectContaining({ successful: true }),
		)
		expect(repo.updateRunProgress).not.toHaveBeenCalled()
		expect(tracker.getActiveRun(7)).toBeNull()
		await expect(tracker.startTracking(7, 0, "Import Teesheet")).resolves.toEqual(
			expect.any(String),
		)
	})

	it("does not start a job whose row can't be written, and frees the event", async () => {
		const { tracker, repo } = createTracker()
		repo.createRun.mockRejectedValueOnce(new Error("Cannot add or update a child row"))

		await expect(tracker.startTracking(7, 0, "Export Roster")).rejects.toThrow(/child row/)

		expect(tracker.getActiveRun(7)).toBeNull()
		await expect(tracker.startTracking(7, 0, "Export Roster")).resolves.toEqual(expect.any(String))
	})

	it("claims the event while the row is being written", async () => {
		const { tracker, repo } = createTracker()
		let finishInsert: () => void = () => {}
		repo.createRun.mockReturnValueOnce(new Promise<void>((resolve) => (finishInsert = resolve)))

		const first = tracker.startTracking(7, 0, "Export Roster")
		await expect(tracker.startTracking(7, 0, "Import Teesheet")).rejects.toThrow(
			/already in progress/,
		)

		finishInsert()
		await expect(first).resolves.toEqual(expect.any(String))
	})

	it("marks runs left over from a restart as interrupted on startup", async () => {
		const { tracker, repo } = createTracker()

		await tracker.onApplicationBootstrap()

		expect(repo.interruptRunning).toHaveBeenCalled()
	})
})
