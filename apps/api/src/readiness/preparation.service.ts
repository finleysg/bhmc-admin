import { Inject, Injectable, Logger } from "@nestjs/common"
import { clubWallClock } from "@repo/domain/functions"
import type { EventPreparation, ReadinessLevel } from "@repo/domain/types"

import { ApiClient } from "../golfgenius/api-client"

import {
	diffTeesheet,
	playApplies,
	playFindings,
	preparationSteps,
	type TeesheetDiff,
	type TeesheetPlace,
} from "./play"
import { PlayRepository } from "./play.repository"
import { ReadinessRepository } from "./readiness.repository"

/**
 * An event's pre-event preparation: the checklist and Ready to Play findings, worked out from the
 * integration log, registrations, pairings, and documents. Nothing is stored.
 */
@Injectable()
export class PreparationService {
	private readonly logger = new Logger(PreparationService.name)

	constructor(
		@Inject(PlayRepository) private readonly play: PlayRepository,
		@Inject(ReadinessRepository) private readonly readiness: ReadinessRepository,
		@Inject(ApiClient) private readonly golfGenius: ApiClient,
	) {}

	/**
	 * `live` also reads Golf Genius's tee sheet to call out groups changed since the import. It
	 * calls Golf Genius, so only the event's Preparation page asks for it.
	 */
	async forEvent(
		eventId: number,
		options: { live?: boolean } = {},
		now = new Date(),
	): Promise<EventPreparation> {
		const snapshot = await this.play.loadSnapshot(eventId)
		const applies = playApplies(snapshot.event, now, clubWallClock(now.toISOString()).date)
		if (options.live && applies && snapshot.ggId && snapshot.lastTeesheetImport) {
			const live = await this.liveTeesheetDiff(eventId, snapshot.ggId)
			if (live) snapshot.liveTeesheet = live
		}

		const dismissals = await this.readiness.findDismissalsForEvent(eventId)
		const findings = applies
			? playFindings(snapshot).map((f) => ({
					...f,
					dismissed:
						f.severity === "warning" &&
						dismissals.some((d) => d.code === f.code && d.subject === f.subject),
				}))
			: []
		const level: ReadinessLevel = findings.some((f) => f.severity === "blocking")
			? "red"
			: findings.some((f) => !f.dismissed)
				? "yellow"
				: "green"

		return {
			eventId,
			applies,
			steps: preparationSteps(snapshot),
			readiness: { eventId, milestone: "play", applies, level, findings },
		}
	}

	/** Golf Genius's live tee sheet against the imported pairings; null if it can't be read. */
	private async liveTeesheetDiff(eventId: number, ggId: string): Promise<TeesheetDiff | null> {
		try {
			const rounds = await this.play.roundsWithGgIds(eventId)
			const live: TeesheetPlace[] = []
			for (const r of rounds) {
				const groups = await this.golfGenius.getRoundTeeSheet(ggId, r.ggId, true)
				for (const group of groups) {
					for (const p of group.players) {
						const playerId = Number(p.custom_fields?.bhmc_player_id)
						if (!playerId) continue
						live.push({
							roundNumber: r.roundNumber,
							playerId,
							name: p.name,
							groupGgid: group.foursome_ggid,
							teeTime: group.tee_time ?? "",
						})
					}
				}
			}
			return diffTeesheet(await this.play.importedPlaces(eventId), live)
		} catch (error: unknown) {
			// Advisory only: without Golf Genius the page still shows everything else.
			this.logger.warn(
				`Could not read Golf Genius's tee sheet for event ${eventId}: ${String(error)}`,
			)
			return null
		}
	}
}
