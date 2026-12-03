import { randomUUID } from "node:crypto"

import { Inject, Injectable, Logger, OnApplicationBootstrap, Optional } from "@nestjs/common"
import {
	IntegrationActionName,
	PlayerProgressEvent,
	TournamentProgressEvent,
} from "@repo/domain/types"

import { IntegrationLogRepository } from "../integration-log.repository"
import {
	DEFAULT_TRACKER_CONFIG,
	ExportResult,
	ImportResult,
	OperationResult,
	TrackerConfig,
} from "../dto"

type ProgressEvent = PlayerProgressEvent | TournamentProgressEvent

interface ActiveRun {
	runId: string
	actionName: IntegrationActionName
	/** Every write for the run goes through this chain, so they land in order. */
	writes: Promise<void>
	lastProgress: ProgressEvent
	lastWriteAt: number
	pendingWrite: NodeJS.Timeout | null
}

/**
 * Tracks a background Golf Genius job in its integration log row.
 *
 * The row is written as "running" when the job starts, its `progress` is kept current while it
 * works (at most once per `progressWriteMs`), and it is finished as "complete" or "error". Clients
 * poll the row by run id, so progress survives a dropped connection or a page reload.
 * One job runs per event at a time.
 */
@Injectable()
export class ProgressTracker implements OnApplicationBootstrap {
	private readonly logger = new Logger(ProgressTracker.name)

	private readonly activeRuns = new Map<number, ActiveRun>()
	private readonly operationResults = new Map<number, OperationResult>()
	private readonly config: TrackerConfig

	constructor(
		@Inject(IntegrationLogRepository) private readonly integrationLog: IntegrationLogRepository,
		@Optional() config?: Partial<TrackerConfig>,
	) {
		this.config = { ...DEFAULT_TRACKER_CONFIG, ...config }
	}

	async onApplicationBootstrap(): Promise<void> {
		const interrupted = await this.integrationLog.interruptRunning()
		if (interrupted > 0) {
			this.logger.warn(`Marked ${interrupted} Golf Genius run(s) interrupted by a restart`)
		}
	}

	/**
	 * Start tracking a player-based job: its log row is written before this resolves, so call it
	 * before doing any work. Resolves to the run id.
	 */
	startTracking(
		eventId: number,
		totalPlayers: number,
		actionName: IntegrationActionName,
	): Promise<string> {
		return this.start(eventId, actionName, {
			totalPlayers,
			processedPlayers: 0,
			status: "processing",
			message: "Starting...",
		})
	}

	/**
	 * Start tracking a tournament-based job (see `startTracking`). Resolves to the run id.
	 */
	startTournamentTracking(
		eventId: number,
		totalTournaments: number,
		actionName: IntegrationActionName,
	): Promise<string> {
		return this.start(eventId, actionName, {
			totalTournaments,
			processedTournaments: 0,
			status: "processing",
			message: "Starting import...",
		})
	}

	/** The job running for an event, if any. */
	getActiveRun(eventId: number): { runId: string; actionName: IntegrationActionName } | null {
		const run = this.activeRuns.get(eventId)
		return run ? { runId: run.runId, actionName: run.actionName } : null
	}

	emitProgress(eventId: number, progress: ProgressEvent): void {
		const run = this.activeRuns.get(eventId)
		if (!run) return
		run.lastProgress = progress
		if (run.pendingWrite) return

		const wait = run.lastWriteAt + this.config.progressWriteMs - Date.now()
		if (wait <= 0) {
			this.writeProgress(run)
		} else {
			run.pendingWrite = setTimeout(() => {
				run.pendingWrite = null
				this.writeProgress(run)
			}, wait)
		}
	}

	emitTournamentProgress(eventId: number, progress: TournamentProgressEvent): void {
		this.emitProgress(eventId, progress)
	}

	/**
	 * Mark a roster export as complete
	 */
	async completeExport(eventId: number, result: ExportResult): Promise<void> {
		this.setResult(eventId, result)
		await this.finish(eventId, {
			successful: true,
			details: JSON.stringify(result, null, 2),
			progress: {
				totalPlayers: result.totalPlayers,
				processedPlayers: result.totalPlayers,
				status: "complete",
				message: "Export complete",
			},
		})
	}

	/**
	 * Mark a roster export as failed
	 */
	async errorExport(eventId: number, error: string, result?: Partial<ExportResult>): Promise<void> {
		if (result) {
			this.setResult(eventId, result as ExportResult)
		}
		await this.finish(eventId, {
			successful: false,
			details: JSON.stringify({ error, result: this.getResult(eventId) }, null, 2),
			progress: {
				totalPlayers: result?.totalPlayers ?? 0,
				processedPlayers: 0,
				status: "error",
				message: error,
			},
		})
	}

	/**
	 * Mark an operation as complete
	 */
	async completeOperation(eventId: number, result: OperationResult): Promise<void> {
		this.setResult(eventId, result)

		const isImport = "actionName" in result && "totalProcessed" in result
		const totalPlayers = isImport ? result.totalProcessed : result.totalPlayers
		const actionName = isImport ? result.actionName : "Export Roster"

		await this.finish(eventId, {
			successful: true,
			details: JSON.stringify(result, null, 2),
			progress: {
				totalPlayers,
				processedPlayers: totalPlayers,
				status: "complete",
				message: `${actionName} complete`,
			},
		})
	}

	/**
	 * Mark an operation as failed
	 */
	async errorOperation(
		eventId: number,
		_actionName: IntegrationActionName,
		error: string,
		result?: Partial<OperationResult>,
	): Promise<void> {
		const isImportResult = result && "totalProcessed" in result
		const totalPlayers = isImportResult
			? ((result as ImportResult).totalProcessed ?? 0)
			: ((result as ExportResult)?.totalPlayers ?? 0)

		if (result) {
			this.setResult(eventId, result as OperationResult)
		}

		await this.finish(eventId, {
			successful: false,
			details: JSON.stringify({ error, result: this.getResult(eventId) }, null, 2),
			progress: { totalPlayers, processedPlayers: 0, status: "error", message: error },
		})
	}

	/**
	 * Store an operation result
	 */
	setResult(eventId: number, result: OperationResult): void {
		this.operationResults.set(eventId, result)

		setTimeout(() => {
			this.operationResults.delete(eventId)
		}, this.config.resultCleanupMs).unref()
	}

	/**
	 * Get a stored operation result
	 */
	getResult(eventId: number): OperationResult | null {
		return this.operationResults.get(eventId) ?? null
	}

	isOperationActive(eventId: number): boolean {
		return this.activeRuns.has(eventId)
	}

	getActiveOperations(): number[] {
		return Array.from(this.activeRuns.keys())
	}

	private async start(
		eventId: number,
		actionName: IntegrationActionName,
		progress: ProgressEvent,
	): Promise<string> {
		if (this.activeRuns.has(eventId)) {
			throw new Error(`Operation already in progress for event ${eventId}`)
		}

		const runId = randomUUID()
		const run: ActiveRun = {
			runId,
			actionName,
			writes: Promise.resolve(),
			lastProgress: progress,
			lastWriteAt: Date.now(),
			pendingWrite: null,
		}
		// Claim the event before the insert, so a second start can't slip in while it runs.
		this.activeRuns.set(eventId, run)
		try {
			await this.integrationLog.createRun(eventId, actionName, runId, progress)
		} catch (error) {
			// No row means nobody could follow the job, so it must not start.
			this.activeRuns.delete(eventId)
			throw error
		}
		return runId
	}

	private writeProgress(run: ActiveRun): void {
		run.lastWriteAt = Date.now()
		const progress = run.lastProgress
		this.enqueue(run, () => this.integrationLog.updateRunProgress(run.runId, progress))
	}

	private async finish(
		eventId: number,
		outcome: { successful: boolean; details: string; progress: ProgressEvent },
	): Promise<void> {
		const run = this.activeRuns.get(eventId)
		if (!run) {
			this.logger.warn(`No active run to finish for event ${eventId}`)
			return
		}
		if (run.pendingWrite) {
			clearTimeout(run.pendingWrite)
			run.pendingWrite = null
		}
		this.activeRuns.delete(eventId)
		this.enqueue(run, () => this.integrationLog.finishRun(run.runId, outcome))
		await run.writes
	}

	private enqueue(run: ActiveRun, write: () => Promise<void>): void {
		run.writes = run.writes.then(write).catch((error: unknown) => {
			this.logger.error(`Failed to write ${run.actionName} run ${run.runId}`, String(error))
		})
	}
}
