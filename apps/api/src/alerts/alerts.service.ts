import { Inject, Injectable, Logger } from "@nestjs/common"
import type { AlertType } from "@repo/domain/types"

import { MailService } from "../mail/mail.service"

import { AlertDigestEmail } from "./alert-digest-email"
import { AlertSubscriptionsRepository } from "./alert-subscriptions.repository"
import { ALERT_SOURCES, type AlertDigest, type AlertSource } from "./alerts.types"

/** Alerts go out at 7am Central; dates in the email are the club's. */
export const ALERT_TIME_ZONE = "America/Chicago"

@Injectable()
export class AlertsService {
	private readonly logger = new Logger(AlertsService.name)

	constructor(
		@Inject(ALERT_SOURCES) private readonly sources: AlertSource[],
		@Inject(AlertSubscriptionsRepository)
		private readonly subscriptions: AlertSubscriptionsRepository,
		@Inject(MailService) private readonly mail: MailService,
	) {}

	/** What today's run would send: one digest per admin, listing the findings they opted in to. */
	async plan(today: Date): Promise<AlertDigest[]> {
		const byEmail = new Map<string, AlertDigest>()
		const recipients = new Map<AlertType, string[]>()

		for (const source of this.sources) {
			for (const { alert, ...finding } of await source.findings(today)) {
				if (!recipients.has(alert)) {
					const emails = await this.subscriptions.emailsFor(alert)
					if (emails.length === 0) this.logger.warn(`No admin has opted in to ${alert} alerts`)
					// One copy per address, even if two accounts share it.
					recipients.set(alert, [...new Set(emails.map((e) => e.trim().toLowerCase()))])
				}
				for (const email of recipients.get(alert)!) {
					const digest = byEmail.get(email) ?? { email, findings: [] }
					digest.findings.push(finding)
					byEmail.set(email, digest)
				}
			}
		}
		return [...byEmail.values()].sort((a, b) => a.email.localeCompare(b.email))
	}

	/**
	 * Sends today's digests. Nothing is sent when there are no findings. A failed
	 * send is logged and the rest still go out.
	 */
	async run(today: Date): Promise<{ sent: number; failed: number }> {
		const digests = await this.plan(today)
		const date = today.toLocaleDateString("en-US", {
			timeZone: ALERT_TIME_ZONE,
			dateStyle: "medium",
		})
		let sent = 0
		let failed = 0
		for (const digest of digests) {
			try {
				await this.mail.sendEmail({
					to: digest.email,
					subject: `BHMC admin alerts: ${digest.findings.length} item${digest.findings.length === 1 ? "" : "s"}`,
					template: AlertDigestEmail({ date, findings: digest.findings }),
				})
				sent++
			} catch (error) {
				failed++
				this.logger.error(`Alert digest to ${digest.email} failed`, error)
			}
		}
		return { sent, failed }
	}
}
