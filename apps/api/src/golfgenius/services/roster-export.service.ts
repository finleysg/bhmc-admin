import {
	BadGatewayException,
	BadRequestException,
	ConflictException,
	Inject,
	Injectable,
	Logger,
} from "@nestjs/common"
import { CompleteClubEvent, RegisteredPlayer, RosterSyncPreview } from "@repo/domain/types"

import { EventsService } from "../../events/events.service"
import { EventRosterService } from "../../registration/services/event-roster.service"
import { ApiClient } from "../api-client"
import { GgMember } from "../api-data"
import { ExportResult } from "../dto"
import { ProgressTracker } from "./progress-tracker"
import { RosterPlayerTransformer } from "./roster-player-transformer"
import { planRosterSync, rosterPlanId, type RosterEntry, type RosterPlan } from "./roster-sync-plan"

/**
 * Keeps an event's Golf Genius roster in step with its registered players: adds new players,
 * updates players whose details changed, and removes players who are no longer registered.
 *
 * Golf Genius writes go one at a time, never in parallel: concurrent writes have duplicated or
 * dropped custom fields in Golf Genius.
 */
@Injectable()
export class RosterExportService {
	private readonly logger = new Logger(RosterExportService.name)

	constructor(
		@Inject(EventsService) private readonly events: EventsService,
		@Inject(EventRosterService) private readonly registration: EventRosterService,
		@Inject(ApiClient) private readonly apiClient: ApiClient,
		@Inject(ProgressTracker) private readonly progressTracker: ProgressTracker,
		@Inject(RosterPlayerTransformer) private readonly playerTransformer: RosterPlayerTransformer,
	) {}

	async previewRosterSync(eventId: number): Promise<RosterSyncPreview> {
		const { plan } = await this.buildPlan(eventId)
		return {
			eventId,
			planId: rosterPlanId(plan),
			add: plan.add.map(({ slotId, name }) => ({ slotId, name })),
			update: plan.update.map(({ memberId, slotId, name, changes }) => ({
				memberId,
				slotId,
				name,
				changes,
			})),
			remove: plan.remove.map(({ memberId, name }) => ({ memberId, name })),
			unchanged: plan.unchanged.length,
		}
	}

	/**
	 * Apply the previewed roster sync in the background and return its run id. Refused when the
	 * plan differs from the one previewed (`planId`), so nothing the admin didn't see is written.
	 */
	async exportEventRoster(eventId: number, planId: string | undefined): Promise<string> {
		if (!planId) {
			throw new BadRequestException("Preview the roster sync first, then apply that preview.")
		}
		const { event, plan } = await this.buildPlan(eventId)
		if (rosterPlanId(plan) !== planId) {
			throw new ConflictException(
				"Registrations or the Golf Genius roster changed since the preview. Preview it again.",
			)
		}

		const writes = plan.add.length + plan.update.length + plan.remove.length
		const runId = await this.progressTracker.startTracking(eventId, writes, "Export Roster")

		this.applyPlan(event, plan).catch((error: unknown) => {
			const message = error instanceof Error ? error.message : "Unknown error"
			this.logger.error(`Roster sync failed for event ${eventId}`, message)
			this.progressTracker.errorExport(eventId, message).catch(() => {})
		})

		return runId
	}

	private async buildPlan(
		eventId: number,
	): Promise<{ event: CompleteClubEvent; plan: RosterPlan }> {
		const event = await this.events.getCompleteClubEventById(eventId)
		if (!event.ggId) {
			throw new BadRequestException("This event isn't linked to Golf Genius. Run Sync Event first.")
		}
		if (event.eventRounds.length === 0) {
			throw new BadRequestException("This event has no Golf Genius rounds. Run Sync Event first.")
		}

		// Without Golf Genius's roster every player would look new and be registered twice.
		let roster: GgMember[]
		try {
			roster = await this.apiClient.getEventRoster(event.ggId)
		} catch (error: unknown) {
			throw new BadGatewayException(
				`Could not read the Golf Genius roster, so nothing was changed: ${String(error)}`,
			)
		}

		const players = await this.registration.getRegisteredPlayers(eventId)
		const entries = players.map((p) => this.toEntry(event, p, players))
		return { event, plan: planRosterSync(entries, roster) }
	}

	private toEntry(
		event: CompleteClubEvent,
		registered: RegisteredPlayer,
		all: RegisteredPlayer[],
	): RosterEntry {
		const payload = this.playerTransformer.transformToGgMember(registered, {
			event,
			group: all.filter((p) => p.registration?.id === registered.registration.id),
			course: registered.course,
		})
		return {
			slotId: registered.slot.id,
			playerId: registered.player.id,
			ghin: registered.player.ghin ?? null,
			name: `${registered.player.firstName} ${registered.player.lastName}`,
			slotGgId: registered.slot.ggId ?? null,
			payload,
		}
	}

	private async applyPlan(event: CompleteClubEvent, plan: RosterPlan): Promise<void> {
		const total = plan.add.length + plan.update.length + plan.remove.length
		const result: ExportResult = {
			eventId: event.id,
			totalPlayers: total,
			created: 0,
			updated: 0,
			removed: 0,
			skipped: plan.unchanged.length,
			errors: [],
		}
		let processed = 0

		// One write at a time (see the class comment). A failed write is recorded and the rest go on.
		const step = async (label: string, slotId: number | undefined, write: () => Promise<void>) => {
			try {
				await write()
			} catch (error: unknown) {
				result.errors.push({ slotId, error: `${label}: ${String(error)}` })
			}
			processed += 1
			this.progressTracker.emitProgress(event.id, {
				totalPlayers: total,
				processedPlayers: processed,
				status: "processing",
				message: label,
			})
		}

		for (const add of plan.add) {
			await step(`Add ${add.name}`, add.slotId, async () => {
				const created = await this.apiClient.createMemberRegistration(event.ggId, add.payload)
				await this.registration.assignSlotGgId(event.id, add.slotId, created.member_id_str)
				result.created += 1
			})
		}
		for (const update of plan.update) {
			await step(`Update ${update.name}`, update.slotId, async () => {
				await this.apiClient.updateMemberRegistration(event.ggId, update.memberId, update.payload)
				await this.registration.assignSlotGgId(event.id, update.slotId, update.memberId)
				result.updated += 1
			})
		}
		for (const remove of plan.remove) {
			await step(`Remove ${remove.name}`, undefined, async () => {
				await this.apiClient.deleteMemberRegistration(event.ggId, remove.memberId)
				await this.registration.clearSlotGgId(event.id, remove.memberId)
				result.removed += 1
			})
		}
		// Unchanged players need no Golf Genius call, but their slot may not hold the member id yet.
		for (const same of plan.unchanged) {
			if (same.slotGgId !== same.memberId) {
				await this.registration.assignSlotGgId(event.id, same.slotId, same.memberId)
			}
		}

		await this.progressTracker.completeExport(event.id, result)
	}
}
