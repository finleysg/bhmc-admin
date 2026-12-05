import {
	BadRequestException,
	ConflictException,
	HttpException,
	Inject,
	Injectable,
	NotFoundException,
} from "@nestjs/common"
import type { IntegrationActionName } from "@repo/domain/types"

import type { IntegrationLogRow } from "../../database"
import { IntegrationLogRepository } from "../integration-log.repository"
import { EventSyncService } from "./event-sync.service"
import { ImportAllResultsService } from "./import-all-results.service"
import { ImportChampionsService } from "./import-champions.service"
import { LowScoresImportService } from "./low-scores-import.service"
import { PointsImportService } from "./points-import.service"
import { ProgressTracker } from "./progress-tracker"
import { RosterExportService } from "./roster-export.service"
import { ScoresImportService } from "./scores-import.service"
import { TeesheetImportService } from "./teesheet-import.service"

/** Background jobs, by the name that starts them (the HTTP path segment). */
export const JOB_ACTIONS = {
	"export-roster": "Export Roster",
	"import-teesheet": "Import Teesheet",
	"import-scores": "Import Scores",
	"import-points": "Import Points",
	"import-results": "Import Results",
} as const satisfies Record<string, IntegrationActionName>

export type GolfGeniusJob = keyof typeof JOB_ACTIONS

export const isGolfGeniusJob = (job: string): job is GolfGeniusJob =>
	Object.hasOwn(JOB_ACTIONS, job)

/**
 * Starts Golf Genius jobs and reports on them, for the admin (HTTP), MCP, and the CLI alike, so
 * each gets the same one-job-per-event rule and the same integration log entries.
 */
@Injectable()
export class GolfGeniusJobsService {
	constructor(
		@Inject(EventSyncService) private readonly eventSync: EventSyncService,
		@Inject(RosterExportService) private readonly rosterExport: RosterExportService,
		@Inject(TeesheetImportService) private readonly teesheetImport: TeesheetImportService,
		@Inject(ScoresImportService) private readonly scoresImport: ScoresImportService,
		@Inject(PointsImportService) private readonly pointsImport: PointsImportService,
		@Inject(ImportAllResultsService) private readonly importAllResults: ImportAllResultsService,
		@Inject(LowScoresImportService) private readonly lowScores: LowScoresImportService,
		@Inject(ImportChampionsService) private readonly champions: ImportChampionsService,
		@Inject(ProgressTracker) private readonly progressTracker: ProgressTracker,
		@Inject(IntegrationLogRepository) private readonly integrationLog: IntegrationLogRepository,
	) {}

	/**
	 * Starts a job in the background and returns its run id straight away; follow it with `run`.
	 * If the same job is already running for the event, its run id is returned instead. Roster
	 * sync applies the plan previewed with `planId` (see RosterExportService).
	 */
	async start(
		eventId: number,
		job: GolfGeniusJob,
		options: { planId?: string } = {},
	): Promise<string> {
		const active = this.progressTracker.getActiveRun(eventId)
		if (active) {
			if (active.actionName === JOB_ACTIONS[job]) return active.runId
			throw new ConflictException(`${active.actionName} is already running for this event`)
		}
		try {
			switch (job) {
				case "export-roster":
					return await this.rosterExport.exportEventRoster(eventId, options.planId)
				case "import-teesheet":
					return await this.teesheetImport.importTeesheet(eventId)
				case "import-scores":
					return await this.scoresImport.importScoresForEventStream(eventId)
				case "import-points":
					return await this.pointsImport.importPointsResultsStream(eventId)
				case "import-results":
					return await this.importAllResults.importAllResultsStream(eventId)
			}
		} catch (error) {
			if (error instanceof HttpException) throw error
			throw new BadRequestException(error instanceof Error ? error.message : String(error))
		}
	}

	/** A run's integration log row: its status, progress, and (once finished) what it did. */
	async run(runId: string): Promise<IntegrationLogRow> {
		const run = await this.integrationLog.findRun(runId)
		if (!run) throw new NotFoundException(`No Golf Genius run ${runId}`)
		return run
	}

	/**
	 * Links the event to its Golf Genius event (by date) and syncs its rounds, tournaments, and
	 * courses. Logged as Sync Event, whether it works or not.
	 */
	async syncEvent(eventId: number) {
		try {
			const summary = {
				...(await this.eventSync.syncEvent(eventId)),
				...(await this.eventSync.syncCourses(eventId)),
			}
			await this.integrationLog.createLogEntry({
				actionName: "Sync Event",
				actionDate: new Date(),
				details: JSON.stringify(summary, null, 2),
				eventId,
				isSuccessful: 1,
			})
			return summary
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error)
			await this.integrationLog.createLogEntry({
				actionName: "Sync Event",
				actionDate: new Date(),
				details: JSON.stringify({ error: message }, null, 2),
				eventId,
				isSuccessful: 0,
			})
			// Golf Genius's answer ("no event on that date") is the operator's to fix: say it.
			if (error instanceof HttpException) throw error
			throw new BadRequestException(message)
		}
	}

	/**
	 * Records the season's new low scores on each course from the event's imported scores. Logged
	 * as Import Low Scores, whether it works or not.
	 */
	async importLowScores(eventId: number) {
		return this.logged("Import Low Scores", eventId, () => this.lowScores.importLowScores(eventId))
	}

	/**
	 * Replaces the event's champions with each tournament's winners. Logged as Import Champions,
	 * whether it works or not.
	 */
	async importChampions(eventId: number) {
		return this.logged("Import Champions", eventId, () => this.champions.importChampions(eventId))
	}

	/** Runs a one-step action and logs its result, or its error (which is then rethrown). */
	private async logged<T>(
		actionName: IntegrationActionName,
		eventId: number,
		action: () => Promise<T>,
	): Promise<T> {
		try {
			const result = await action()
			await this.integrationLog.createLogEntry({
				actionName,
				actionDate: new Date(),
				details: JSON.stringify(result, null, 2),
				eventId,
				isSuccessful: 1,
			})
			return result
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error)
			await this.integrationLog.createLogEntry({
				actionName,
				actionDate: new Date(),
				details: JSON.stringify({ error: message }, null, 2),
				eventId,
				isSuccessful: 0,
			})
			if (error instanceof HttpException) throw error
			throw new BadRequestException(message)
		}
	}
}
