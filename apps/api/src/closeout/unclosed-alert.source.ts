import { Inject, Injectable } from "@nestjs/common"

import type { AlertFinding, AlertRecipient, AlertSource } from "../alerts/alerts.types"
import { SettingsService } from "../settings"

import { CloseoutRepository } from "./closeout.repository"
import { CloseoutService } from "./closeout.service"

const DAY_MS = 86_400_000

/**
 * Tells the configured recipients (Event Admins when there are none) about events whose results
 * were imported more than the configured number of days ago and that still aren't closed, so
 * their payouts stay Pending.
 */
@Injectable()
export class UnclosedAlertSource implements AlertSource {
	readonly name = "Results not closed"

	constructor(
		@Inject(CloseoutRepository) private readonly repository: CloseoutRepository,
		@Inject(CloseoutService) private readonly closeout: CloseoutService,
		@Inject(SettingsService) private readonly settings: SettingsService,
	) {}

	async findings(today: Date): Promise<AlertFinding[]> {
		const days = await this.settings.get("closeout.unclosedAlertDays")
		const emails = await this.settings.get("closeout.unclosedAlertRecipients")
		const recipients: AlertRecipient[] =
			emails.length > 0 ? emails.map((email) => ({ email })) : [{ role: "event-admin" }]

		const events = await this.repository.eventsWithResultsImportedBy(
			new Date(today.getTime() - days * DAY_MS),
		)
		const findings: AlertFinding[] = []
		for (const evt of events) {
			const { applies, closed, steps } = await this.closeout.forEvent(evt.id, today)
			if (!applies || closed) continue
			const reclosing = steps.find((s) => s.key === "close")?.state === "stale"
			findings.push({
				source: this.name,
				title: reclosing
					? `${evt.name} (${evt.startDate}): results were imported again after it was closed, and it hasn't been closed again.`
					: `${evt.name} (${evt.startDate}): results were imported more than ${days} day${days === 1 ? "" : "s"} ago, and it isn't closed.`,
				detail:
					"Its payouts stay Pending until it is closed, so they can't be posted or delivered. After the challenge period, close it on the event's Results and Closeout page.",
				recipients,
			})
		}
		return findings
	}
}
