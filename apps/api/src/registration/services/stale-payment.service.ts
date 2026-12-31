import { Inject, Injectable, Logger } from "@nestjs/common"
import { ConfigService } from "@nestjs/config"

import { toDbString, type PaymentRow } from "../../database"
import { MailService } from "../../mail"
import { StripeService } from "../../stripe/stripe.service"
import { isPaymentIntentId } from "../inspector/stripe-check"
import { PaymentsRepository } from "../repositories/payments.repository"
import {
	RegistrationRepository,
	type StaleRegistration,
} from "../repositories/registration.repository"

@Injectable()
export class StalePaymentService {
	private readonly logger = new Logger(StalePaymentService.name)
	/** The paid but unrecorded payments the admin was told of, so each is emailed once per run of the API. */
	private readonly alerted = new Set<string>()

	constructor(
		@Inject(RegistrationRepository) private readonly repository: RegistrationRepository,
		@Inject(PaymentsRepository) private readonly payments: PaymentsRepository,
		@Inject(StripeService) private readonly stripe: StripeService,
		@Inject(MailService) private readonly mail: MailService,
		@Inject(ConfigService) private readonly config: ConfigService,
	) {}

	/**
	 * Ends sign-ups whose payment was started over an hour ago and never finished: cancels the
	 * payment at Stripe, so nobody pays for a spot they lost, lets the spots expire, and emails the
	 * admin and the member. One that can't be ended now is tried again next time.
	 */
	async notifyStalePayments(): Promise<number> {
		const cutoff = new Date(Date.now() - 60 * 60 * 1000) // 1 hour ago
		const staleRegistrations = await this.repository.findStalePaymentProcessingRegistrations(cutoff)

		if (staleRegistrations.length === 0) return 0

		const adminEmail = this.config.getOrThrow<string>("ADMIN_NOTIFICATION_EMAIL")
		let count = 0
		for (const reg of staleRegistrations) {
			try {
				const payments = await this.payments.findPaymentsForRegistration(reg.registrationId)
				const open = payments.filter((p) => !p.confirmed)
				// Paid or waived, so not abandoned.
				if (payments.length > 0 && open.length === 0) continue
				if (!(await this.closePayments(adminEmail, reg, open, cutoff))) continue
				if (!(await this.repository.expireAwaitingSlots(reg.registrationId))) continue
				count++
				await this.notify(
					adminEmail,
					reg,
					open.find((p) => isPaymentIntentId(p.paymentCode)) ?? open[0],
				)
			} catch (error) {
				this.logger.error(
					`Failed to end the stale payment of registration ${reg.registrationId}: ${error instanceof Error ? error.message : "Unknown error"}`,
				)
			}
		}
		return count
	}

	/**
	 * Cancels a registration's unfinished payments at Stripe. False, canceling nothing, when one was
	 * started after `cutoff`, was paid, or is being processed. The admin is emailed about one that
	 * was paid, which isn't recorded here: its spots stay held until someone settles it.
	 */
	private async closePayments(
		adminEmail: string,
		reg: StaleRegistration,
		open: PaymentRow[],
		cutoff: Date,
	): Promise<boolean> {
		if (open.some((p) => p.paymentDate !== null && p.paymentDate > toDbString(cutoff))) return false

		const toCancel: string[] = []
		for (const { id, paymentCode } of open.filter((p) => isPaymentIntentId(p.paymentCode))) {
			const intent = await this.stripe.retrievePaymentIntent(paymentCode)
			if (intent.status === "succeeded") {
				this.logger.error(
					`Payment ${paymentCode} of registration ${reg.registrationId} was paid but isn't recorded`,
				)
				if (!this.alerted.has(paymentCode)) {
					await this.mail.sendUnrecordedPaymentAlert([adminEmail], {
						eventName: reg.eventName,
						players: reg.players,
						registrationId: reg.registrationId,
						paymentId: id,
						paymentCode,
					})
					this.alerted.add(paymentCode)
				}
				return false
			}
			if (intent.status === "processing" || intent.created * 1000 > cutoff.getTime()) return false
			if (intent.status !== "canceled") toCancel.push(paymentCode)
		}
		for (const code of toCancel) await this.stripe.cancelPaymentIntent(code)
		return true
	}

	private async notify(
		adminEmail: string,
		reg: StaleRegistration,
		payment?: PaymentRow,
	): Promise<void> {
		const recipients = [...new Set([adminEmail, reg.paymentUserEmail])]
		const eventDate = new Date(reg.eventDate).toLocaleDateString("en-US", {
			weekday: "long",
			month: "long",
			day: "numeric",
			year: "numeric",
		})
		try {
			await this.mail.sendStalePaymentNotification(recipients, {
				eventName: reg.eventName,
				eventDate,
				registrationDate: new Date(reg.createdDate).toLocaleString("en-US"),
				registrationId: reg.registrationId,
				players: reg.players,
				paymentCode: payment?.paymentCode ?? null,
			})
		} catch (error) {
			this.logger.error(
				`Failed to send failed payment notification for registration ${reg.registrationId}: ${error instanceof Error ? error.message : "Unknown error"}`,
			)
		}
	}
}
