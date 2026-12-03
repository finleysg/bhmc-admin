import {
	BadRequestException,
	Body,
	ConflictException,
	Controller,
	Get,
	HttpException,
	Inject,
	Logger,
	NotFoundException,
	Param,
	ParseIntPipe,
	Post,
	Query,
	UseInterceptors,
} from "@nestjs/common"
import { IntegrationActionName } from "@repo/domain/types"

import { EventAdmin } from "../auth"

import { EventsService } from "../events/events.service"
import { LogIntegrationInterceptor } from "./interceptors/log-integration.interceptor"
import { EventSyncService } from "./services/event-sync.service"
import { ImportAllResultsService } from "./services/import-all-results.service"
import { ImportChampionsService } from "./services/import-champions.service"
import { IntegrationLogRepository } from "./integration-log.repository"
import { LowScoresImportService } from "./services/low-scores-import.service"
import { MemberSyncService } from "./services/member-sync.service"
import { PointsImportService } from "./services/points-import.service"
import { ProgressTracker } from "./services/progress-tracker"
import { RosterExportService } from "./services/roster-export.service"
import { ScoresImportService } from "./services/scores-import.service"
import { TeesheetImportService } from "./services/teesheet-import.service"

/** Background jobs, by the path segment that starts them. */
const JOB_ACTIONS = {
	"export-roster": "Export Roster",
	"import-teesheet": "Import Teesheet",
	"import-scores": "Import Scores",
	"import-points": "Import Points",
	"import-results": "Import Results",
} as const satisfies Record<string, IntegrationActionName>

type GolfGeniusJob = keyof typeof JOB_ACTIONS

@Controller("golfgenius")
@EventAdmin()
export class GolfgeniusController {
	private readonly logger = new Logger(GolfgeniusController.name)

	constructor(
		@Inject(MemberSyncService) private readonly memberSync: MemberSyncService,
		@Inject(EventSyncService) private readonly eventSync: EventSyncService,
		@Inject(ScoresImportService) private readonly scoresImport: ScoresImportService,
		@Inject(RosterExportService) private readonly rosterExport: RosterExportService,
		@Inject(PointsImportService) private readonly pointsImport: PointsImportService,
		@Inject(ImportAllResultsService) private readonly importAllResults: ImportAllResultsService,
		@Inject(ImportChampionsService) private readonly champions: ImportChampionsService,
		@Inject(LowScoresImportService) private readonly lowScoresImport: LowScoresImportService,
		@Inject(IntegrationLogRepository) private readonly integrationLog: IntegrationLogRepository,
		@Inject(TeesheetImportService) private readonly teesheetImport: TeesheetImportService,
		@Inject(EventsService) private readonly events: EventsService,
		@Inject(ProgressTracker) private readonly progressTracker: ProgressTracker,
	) {}

	@Post("/roster/sync")
	async syncRoster() {
		return this.memberSync.syncMembersWithMasterRoster()
	}

	@Post("/roster/sync/:id")
	async syncPlayer(@Param("id") id: string) {
		const pid = parseInt(id, 10)
		return this.memberSync.syncPlayer(pid)
	}

	@Post("/events/:id/sync-event")
	@UseInterceptors(LogIntegrationInterceptor)
	async syncEvent(@Param("id") id: string) {
		const eid = parseInt(id, 10)
		const eventSummary = await this.eventSync.syncEvent(eid)
		const courseSummary = await this.eventSync.syncCourses(eid)
		return { ...eventSummary, ...courseSummary }
	}

	@Post("events/:eventId/close-event")
	@UseInterceptors(LogIntegrationInterceptor)
	async closeEvent(@Param("eventId", ParseIntPipe) eventId: number) {
		return this.events.closeEvent(eventId)
	}

	@Post("events/:eventId/import-low-scores")
	@UseInterceptors(LogIntegrationInterceptor)
	async importLowScores(@Param("eventId", ParseIntPipe) eventId: number) {
		return this.lowScoresImport.importLowScores(eventId)
	}

	@Post("events/:eventId/import-champions")
	@UseInterceptors(LogIntegrationInterceptor)
	async importChampions(@Param("eventId", ParseIntPipe) eventId: number) {
		return this.champions.importChampions(eventId)
	}

	@Get("/events/:id/logs")
	async getEventLogs(@Param("id") id: string, @Query("actionName") actionName?: string) {
		const eid = parseInt(id, 10)
		return this.integrationLog.getLogsByEventId(eid, actionName)
	}

	/**
	 * Start a background job (roster export or an import) and return its run id straight away.
	 * Poll `GET /golfgenius/runs/:runId` for progress. If the same job is already running for the
	 * event, its run id is returned instead of starting another.
	 */
	/** What Sync Roster would add, update, and remove in Golf Genius; nothing is written. */
	@Post("/events/:id/roster/preview")
	async previewRosterSync(@Param("id", ParseIntPipe) eventId: number) {
		return this.rosterExport.previewRosterSync(eventId)
	}

	@Post("/events/:id/jobs/:job")
	async startJob(
		@Param("id", ParseIntPipe) eventId: number,
		@Param("job") job: string,
		@Body() body: { planId?: string } = {},
	): Promise<{ runId: string }> {
		const start = this.jobStarters[job as GolfGeniusJob]
		if (!start) {
			throw new NotFoundException(`Unknown Golf Genius job "${job}"`)
		}

		const active = this.progressTracker.getActiveRun(eventId)
		if (active) {
			if (active.actionName === JOB_ACTIONS[job as GolfGeniusJob]) {
				return { runId: active.runId }
			}
			throw new ConflictException(`${active.actionName} is already running for this event`)
		}

		try {
			return { runId: await start(eventId, body) }
		} catch (error) {
			if (error instanceof HttpException) throw error
			throw new BadRequestException(error instanceof Error ? error.message : String(error))
		}
	}

	@Get("/runs/:runId")
	async getRun(@Param("runId") runId: string) {
		const run = await this.integrationLog.findRun(runId)
		if (!run) {
			throw new NotFoundException(`No Golf Genius run ${runId}`)
		}
		return run
	}

	private readonly jobStarters: Record<
		GolfGeniusJob,
		(eventId: number, body: { planId?: string }) => Promise<string>
	> = {
		// Applies the previewed plan; see POST /events/:id/roster/preview.
		"export-roster": (eventId, body) => this.rosterExport.exportEventRoster(eventId, body.planId),
		"import-teesheet": (eventId) => this.teesheetImport.importTeesheet(eventId),
		"import-scores": (eventId) => this.scoresImport.importScoresForEventStream(eventId),
		"import-points": (eventId) => this.pointsImport.importPointsResultsStream(eventId),
		"import-results": (eventId) => this.importAllResults.importAllResultsStream(eventId),
	}
}
