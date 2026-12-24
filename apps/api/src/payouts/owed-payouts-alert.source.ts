import { Inject, Injectable } from "@nestjs/common"
import { ConfigService } from "@nestjs/config"
import { clubWallClock, formatCurrency } from "@repo/domain/functions"
import type { PayoutMethod } from "@repo/domain/types"

import type { AlertFinding, AlertSource } from "../alerts/alerts.types"
import { SettingsService } from "../settings"

import { PayoutsRepository } from "./payouts.repository"

const DAY_MS = 86_400_000

const REMINDERS = [
	{
		method: "Credit",
		days: "payouts.creditAlertDays",
		alert: "credit-not-posted",
		title: "of pro shop credit isn't marked posted",
		detail:
			"If the pro shop has entered it in their system, mark it posted. If not, post it, or choose Remind later",
	},
	{
		method: "Cash",
		days: "payouts.cashAlertDays",
		alert: "cash-not-delivered",
		title: "of skins cash isn't marked delivered",
		detail:
			"If the envelopes are at the pro shop, mark it delivered. If not, deliver them, or choose Remind later",
	},
] as const satisfies { method: PayoutMethod; [key: string]: string }[]

/**
 * Reports payouts still Confirmed some days after the event was closed, credit and cash
 * separately, unless someone put the reminder off.
 */
@Injectable()
export class OwedPayoutsAlertSource implements AlertSource {
	readonly name = "Payouts to finish"

	constructor(
		@Inject(PayoutsRepository) private readonly repository: PayoutsRepository,
		@Inject(SettingsService) private readonly settings: SettingsService,
		@Inject(ConfigService) private readonly config: ConfigService,
	) {}

	async findings(today: Date): Promise<AlertFinding[]> {
		const adminUrl = this.config.get<string>("ADMIN_URL")?.replace(/\/+$/, "")
		const clubDate = clubWallClock(today.toISOString()).date
		const findings: AlertFinding[] = []
		for (const reminder of REMINDERS) {
			const days = await this.settings.get(reminder.days)
			const owed = await this.repository.owedSince(
				reminder.method,
				new Date(today.getTime() - days * DAY_MS),
				clubDate,
			)
			for (const evt of owed) {
				findings.push({
					alert: reminder.alert,
					source: this.name,
					title: `${evt.eventName} (${evt.startDate}): ${formatCurrency(Number(evt.total))} ${reminder.title}.`,
					detail: `${reminder.detail}, on the event's page under Payouts in the admin.`,
					...(adminUrl ? { link: `${adminUrl}/payouts/${evt.eventId}` } : {}),
				})
			}
		}
		return findings
	}
}
