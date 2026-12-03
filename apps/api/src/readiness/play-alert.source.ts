import { Inject, Injectable } from "@nestjs/common"
import { clubWallClock } from "@repo/domain/functions"

import type { AlertFinding, AlertSource } from "../alerts/alerts.types"
import { SettingsService } from "../settings"

import { PlayRepository } from "./play.repository"
import { PreparationService } from "./preparation.service"

const DAY_MS = 86_400_000

/**
 * Tells Event Admins about events played within the lead time that still have blocking Ready to
 * Play findings. Warnings (late changes) stay on the event's Preparation page.
 */
@Injectable()
export class PlayAlertSource implements AlertSource {
	readonly name = "Ready to Play"

	constructor(
		@Inject(PlayRepository) private readonly play: PlayRepository,
		@Inject(PreparationService) private readonly preparation: PreparationService,
		@Inject(SettingsService) private readonly settings: SettingsService,
	) {}

	async findings(today: Date): Promise<AlertFinding[]> {
		const leadDays = await this.settings.get("readiness.playAlertLeadDays")
		const from = clubWallClock(today.toISOString()).date
		const to = clubWallClock(new Date(today.getTime() + leadDays * DAY_MS).toISOString()).date
		const events = await this.play.eventsPlayedBetween(from, to)

		const findings: AlertFinding[] = []
		for (const evt of events) {
			const { readiness } = await this.preparation.forEvent(evt.id, {}, today)
			for (const f of readiness.findings.filter((f) => f.severity === "blocking")) {
				findings.push({
					source: this.name,
					title: `${evt.name} (${evt.startDate}): ${f.what}`,
					detail: `${f.why} ${f.fix}`,
					recipients: [{ role: "event-admin" }],
				})
			}
		}
		return findings
	}
}
