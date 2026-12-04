import {
	Body,
	Controller,
	Get,
	Inject,
	Logger,
	NotFoundException,
	Param,
	ParseIntPipe,
	Post,
	Query,
	UseInterceptors,
} from "@nestjs/common"

import { EventAdmin } from "../auth"

import { EventsService } from "../events/events.service"
import { LogIntegrationInterceptor } from "./interceptors/log-integration.interceptor"
import { ImportChampionsService } from "./services/import-champions.service"
import { IntegrationLogRepository } from "./integration-log.repository"
import { LowScoresImportService } from "./services/low-scores-import.service"
import { MemberSyncService } from "./services/member-sync.service"
import { GolfGeniusJobsService, isGolfGeniusJob } from "./services/golf-genius-jobs.service"
import { RosterExportService } from "./services/roster-export.service"

@Controller("golfgenius")
@EventAdmin()
export class GolfgeniusController {
	private readonly logger = new Logger(GolfgeniusController.name)

	constructor(
		@Inject(MemberSyncService) private readonly memberSync: MemberSyncService,
		@Inject(RosterExportService) private readonly rosterExport: RosterExportService,
		@Inject(ImportChampionsService) private readonly champions: ImportChampionsService,
		@Inject(LowScoresImportService) private readonly lowScoresImport: LowScoresImportService,
		@Inject(IntegrationLogRepository) private readonly integrationLog: IntegrationLogRepository,
		@Inject(EventsService) private readonly events: EventsService,
		@Inject(GolfGeniusJobsService) private readonly jobs: GolfGeniusJobsService,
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

	/** Logged as Sync Event by the jobs service (also used by MCP), not the interceptor. */
	@Post("/events/:id/sync-event")
	async syncEvent(@Param("id", ParseIntPipe) eventId: number) {
		return this.jobs.syncEvent(eventId)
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

	/** What Sync Roster would add, update, and remove in Golf Genius; nothing is written. */
	@Post("/events/:id/roster/preview")
	async previewRosterSync(@Param("id", ParseIntPipe) eventId: number) {
		return this.rosterExport.previewRosterSync(eventId)
	}

	/**
	 * Start a background job (roster export or an import) and return its run id straight away.
	 * Poll `GET /golfgenius/runs/:runId` for progress. If the same job is already running for the
	 * event, its run id is returned instead of starting another.
	 */
	@Post("/events/:id/jobs/:job")
	async startJob(
		@Param("id", ParseIntPipe) eventId: number,
		@Param("job") job: string,
		@Body() body: { planId?: string } = {},
	): Promise<{ runId: string }> {
		if (!isGolfGeniusJob(job)) throw new NotFoundException(`Unknown Golf Genius job "${job}"`)
		return { runId: await this.jobs.start(eventId, job, body) }
	}

	@Get("/runs/:runId")
	getRun(@Param("runId") runId: string) {
		return this.jobs.run(runId)
	}
}
