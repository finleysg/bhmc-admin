import { BadRequestException, ConflictException } from "@nestjs/common"

import { GolfGeniusJobsService } from "../golf-genius-jobs.service"

function createService() {
	const eventSync = { syncEvent: jest.fn(), syncCourses: jest.fn() }
	const rosterExport = { exportEventRoster: jest.fn() }
	const teesheetImport = { importTeesheet: jest.fn() }
	const progressTracker = { getActiveRun: jest.fn().mockReturnValue(null) }
	const integrationLog = { createLogEntry: jest.fn().mockResolvedValue({}), findRun: jest.fn() }
	const lowScores = { importLowScores: jest.fn() }
	const champions = { importChampions: jest.fn() }
	const service = new GolfGeniusJobsService(
		eventSync as never,
		rosterExport as never,
		teesheetImport as never,
		{} as never,
		{} as never,
		{} as never,
		lowScores as never,
		champions as never,
		progressTracker as never,
		integrationLog as never,
	)
	return {
		service,
		eventSync,
		rosterExport,
		teesheetImport,
		progressTracker,
		integrationLog,
		lowScores,
		champions,
	}
}

describe("GolfGeniusJobsService", () => {
	describe("syncEvent", () => {
		it("syncs the event and its courses, and logs it", async () => {
			const { service, eventSync, integrationLog } = createService()
			eventSync.syncEvent.mockResolvedValue({ rounds: 1 })
			eventSync.syncCourses.mockResolvedValue({ courses: 3 })

			expect(await service.syncEvent(721)).toEqual({ rounds: 1, courses: 3 })
			expect(integrationLog.createLogEntry).toHaveBeenCalledWith(
				expect.objectContaining({ actionName: "Sync Event", eventId: 721, isSuccessful: 1 }),
			)
		})

		it("logs a failure and says what Golf Genius answered", async () => {
			const { service, eventSync, integrationLog } = createService()
			eventSync.syncEvent.mockRejectedValue(
				new Error("No Golf Genius events found matching start date 2026-12-10"),
			)

			const failure = service.syncEvent(721)

			await expect(failure).rejects.toBeInstanceOf(BadRequestException)
			await expect(failure).rejects.toThrow(/No Golf Genius events found/)
			expect(integrationLog.createLogEntry).toHaveBeenCalledWith(
				expect.objectContaining({ actionName: "Sync Event", isSuccessful: 0 }),
			)
		})
	})

	describe("importLowScores and importChampions", () => {
		it("logs what the import did", async () => {
			const { service, lowScores, integrationLog } = createService()
			lowScores.importLowScores.mockResolvedValue({ East: 1 })

			expect(await service.importLowScores(721)).toEqual({ East: 1 })
			expect(integrationLog.createLogEntry).toHaveBeenCalledWith(
				expect.objectContaining({
					actionName: "Import Low Scores",
					eventId: 721,
					isSuccessful: 1,
					details: JSON.stringify({ East: 1 }, null, 2),
				}),
			)
		})

		it("logs a failure with its message and refuses", async () => {
			const { service, champions, integrationLog } = createService()
			champions.importChampions.mockRejectedValue(new Error("Event 721 has no tournaments"))

			await expect(service.importChampions(721)).rejects.toBeInstanceOf(BadRequestException)
			expect(integrationLog.createLogEntry).toHaveBeenCalledWith(
				expect.objectContaining({
					actionName: "Import Champions",
					isSuccessful: 0,
					details: JSON.stringify({ error: "Event 721 has no tournaments" }, null, 2),
				}),
			)
		})
	})

	describe("start", () => {
		it("starts the roster sync with the previewed plan", async () => {
			const { service, rosterExport } = createService()
			rosterExport.exportEventRoster.mockResolvedValue("run-1")

			expect(await service.start(721, "export-roster", { planId: "plan-abc" })).toBe("run-1")
			expect(rosterExport.exportEventRoster).toHaveBeenCalledWith(721, "plan-abc")
		})

		it("returns the run already going for the same job, and refuses another job", async () => {
			const { service, progressTracker, teesheetImport } = createService()
			progressTracker.getActiveRun.mockReturnValue({
				runId: "run-7",
				actionName: "Import Teesheet",
			})

			expect(await service.start(721, "import-teesheet")).toBe("run-7")
			await expect(service.start(721, "export-roster")).rejects.toBeInstanceOf(ConflictException)
			expect(teesheetImport.importTeesheet).not.toHaveBeenCalled()
		})
	})
})
