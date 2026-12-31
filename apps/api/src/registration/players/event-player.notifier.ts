import { Inject, Injectable, Logger } from "@nestjs/common"
import type { AddPlayersPayment, ClubEvent, Player } from "@repo/domain/types"

import { MailService } from "../../mail/mail.service"
import { toCompleteRegistration } from "../mappers"
import { PaymentsRepository } from "../repositories/payments.repository"
import { RegistrationRepository } from "../repositories/registration.repository"
import { AdminRegistrationService } from "../services/admin-registration.service"
import { RegistrationBroadcastService } from "../services/registration-broadcast.service"

type Recipient = Pick<Player, "firstName" | "email">

/**
 * What happens after a player management change commits: the live tee sheet is told, and the
 * players are emailed. A failed email is logged; it never fails the change.
 */
@Injectable()
export class EventPlayerNotifier {
	private readonly logger = new Logger(EventPlayerNotifier.name)

	constructor(
		@Inject(RegistrationBroadcastService) private readonly broadcast: RegistrationBroadcastService,
		@Inject(MailService) private readonly mail: MailService,
		@Inject(RegistrationRepository) private readonly registrations: RegistrationRepository,
		@Inject(PaymentsRepository) private readonly payments: PaymentsRepository,
		@Inject(AdminRegistrationService) private readonly adminRegistrations: AdminRegistrationService,
	) {}

	changed(eventId: number): void {
		this.broadcast.notifyChange(eventId)
	}

	/** Emails the added players; when payment is requested, the registering user gets its link. */
	async added(
		eventId: number,
		registrationId: number,
		paymentId: number,
		payment: AddPlayersPayment,
		returningPlayerIds: number[],
	): Promise<void> {
		this.changed(eventId)
		await this.send("registration", () =>
			this.adminRegistrations.sendAdminRegistrationNotification(
				eventId,
				registrationId,
				paymentId,
				payment,
				returningPlayerIds,
			),
		)
	}

	async moved(event: ClubEvent, players: Recipient[], from: string, to: string): Promise<void> {
		this.changed(event.id)
		await this.send("move", () => this.mail.sendMoveNotification(players, event, from, to))
	}

	async swapped(
		event: ClubEvent,
		a: { player: Recipient; name: string; newStart: string },
		b: { player: Recipient; name: string; newStart: string },
	): Promise<void> {
		this.changed(event.id)
		await this.send("swap", () =>
			Promise.all([
				this.mail.sendSwapNotification(a.player, b.name, event, a.newStart),
				this.mail.sendSwapNotification(b.player, a.name, event, b.newStart),
			]),
		)
	}

	/**
	 * Tells the replacement player about their group. When they owe more greens fee, links the
	 * group's unpaid payment, if it has one.
	 */
	async replaced(
		event: ClubEvent,
		replacement: Recipient,
		registrationId: number,
		greenFeeDifference: number | null,
	): Promise<void> {
		this.changed(event.id)
		await this.send("replace", async () => {
			const row = await this.registrations.findCompleteRegistrationById(registrationId)
			if (!row) return
			let paymentId: number | undefined
			if (greenFeeDifference !== null && greenFeeDifference > 0) {
				const payments = await this.payments.findPaymentsForRegistration(registrationId)
				paymentId = payments.find((p) => p.confirmed === 0)?.id
			}
			await this.mail.sendPlayerReplacementNotification(
				replacement,
				event,
				toCompleteRegistration(row),
				greenFeeDifference ?? undefined,
				paymentId,
			)
		})
	}

	private async send(what: string, fn: () => Promise<unknown>): Promise<void> {
		try {
			await fn()
		} catch (error) {
			this.logger.error(
				`Failed to send ${what} notification: ${error instanceof Error ? error.message : String(error)}`,
			)
		}
	}
}
