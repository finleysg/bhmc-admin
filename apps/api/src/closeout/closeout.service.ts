import { BadRequestException, Inject, Injectable } from "@nestjs/common"
import { clubWallClock } from "@repo/domain/functions"
import type { ChampionView, EventCloseout, LowScoreView } from "@repo/domain/types"

import { AuditService, type AuditContext } from "../audit"
import { DrizzleService } from "../database"
import { IntegrationLogRepository } from "../golfgenius/integration-log.repository"

import { closeoutApplies, closeoutSteps } from "./closeout"
import { CloseoutRepository } from "./closeout.repository"
import { resultsPdfLayout } from "./results-pdf"

/**
 * An event's closeout: the imports that apply to it and closing it, each marked from the
 * integration log and its results. Nothing is stored.
 */
@Injectable()
export class CloseoutService {
	constructor(
		@Inject(CloseoutRepository) private readonly repository: CloseoutRepository,
		@Inject(DrizzleService) private readonly drizzle: DrizzleService,
		@Inject(AuditService) private readonly audit: AuditService,
		@Inject(IntegrationLogRepository) private readonly integrationLog: IntegrationLogRepository,
	) {}

	async forEvent(eventId: number, now = new Date()): Promise<EventCloseout> {
		const snapshot = await this.repository.loadSnapshot(eventId)
		snapshot.resultsPdf = !(
			"reason" in resultsPdfLayout(await this.repository.resultsPdfInput(eventId))
		)
		const steps = closeoutSteps(snapshot)
		const close = steps.find((s) => s.key === "close")
		return {
			eventId,
			applies: closeoutApplies(snapshot.event, clubWallClock(now.toISOString()).date),
			closed: close?.state === "done",
			pendingPayouts: snapshot.pendingPayouts,
			steps,
		}
	}

	/**
	 * Closes the event: its results are final, so its Pending payouts become Confirmed. Closing
	 * again after results are imported again confirms only the new ones. Audited as `event.close`
	 * and logged as Close Event, whether it works or not.
	 */
	async close(eventId: number, context: AuditContext): Promise<EventCloseout> {
		await this.repository.loadSnapshot(eventId) // 404 for an unknown event
		try {
			const confirmed = await this.drizzle.db.transaction(async (tx) => {
				if ((await this.repository.countTournaments(tx, eventId)) === 0) {
					throw new BadRequestException(
						"The event has no tournaments. Run Sync Event, then import its results.",
					)
				}
				const n = await this.repository.confirmPendingPayouts(tx, eventId)
				await this.audit.record(tx, context, {
					operation: "event.close",
					entityType: "event",
					entityId: eventId,
					eventId,
					before: { pendingPayouts: n },
					after: { pendingPayouts: 0 },
				})
				return n
			})
			await this.log(eventId, true, { confirmed })
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error)
			await this.log(eventId, false, { error: message })
			throw error
		}
		return this.forEvent(eventId)
	}

	lowScores(season: number): Promise<LowScoreView[]> {
		return this.repository.lowScores(season)
	}

	/** Champions for a season or an event (at least one is required). */
	champions(filter: { season?: number; eventId?: number }): Promise<ChampionView[]> {
		if (filter.season === undefined && filter.eventId === undefined) {
			throw new BadRequestException("Give a season or an event")
		}
		return this.repository.champions(filter)
	}

	private async log(eventId: number, ok: boolean, details: Record<string, unknown>) {
		await this.integrationLog.createLogEntry({
			actionName: "Close Event",
			actionDate: new Date(),
			details: JSON.stringify(details, null, 2),
			eventId,
			isSuccessful: ok ? 1 : 0,
		})
	}
}
