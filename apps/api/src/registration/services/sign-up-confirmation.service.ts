import { Inject, Injectable, Logger } from "@nestjs/common"

import {
	type CompletePayment,
	type CompleteRegistration,
	EventTypeChoices,
	NotificationTypeChoices,
	RegistrationStatusChoices,
} from "@repo/domain/types"

import { AuthUserService } from "../../auth"
import { wrapError } from "../../common/errors"
import { EventsService } from "../../events"
import { MailService } from "../../mail"
import { AdminRegistrationService } from "./admin-registration.service"
import { ChangeLogService } from "./changelog.service"

/** What follows a member's confirmed sign-up, paid or free: membership, the email, the change log. */
@Injectable()
export class SignUpConfirmationService {
	private readonly logger = new Logger(SignUpConfirmationService.name)

	constructor(
		@Inject(AdminRegistrationService) private adminRegistrationService: AdminRegistrationService,
		@Inject(ChangeLogService) private changeLogService: ChangeLogService,
		@Inject(AuthUserService) private authUserService: AuthUserService,
		@Inject(EventsService) private eventsService: EventsService,
		@Inject(MailService) private mailService: MailService,
	) {}

	async send(registrationId: number, paymentId: number): Promise<void> {
		try {
			const { registration, payment } =
				await this.adminRegistrationService.getCompleteRegistrationAndPayment(
					registrationId,
					paymentId,
				)

			const user = await this.authUserService.findById(payment.userId)

			if (!user) {
				this.logger.warn(`User ${payment.userId} not found for confirmation email`)
				return
			}

			const event = await this.eventsService.getCompleteClubEventById(payment.eventId, false)
			const year = new Date(event.startDate).getFullYear().toString()

			if (event.eventType === EventTypeChoices.SEASON_REGISTRATION) {
				const playerIds = registration.slots
					.filter((s) => s.status === RegistrationStatusChoices.RESERVED && s.playerId)
					.map((s) => s.playerId!)
				await this.adminRegistrationService.updateMembershipStatus(playerIds, +year)
			}

			this.logger.log(
				`Sending confirmation email for notification type ${payment.notificationType} to ${user.email}.`,
			)

			switch (payment.notificationType) {
				case NotificationTypeChoices.RETURNING_MEMBER:
					await this.mailService.sendWelcomeBackEmail(
						{ firstName: user.firstName, email: user.email },
						year,
					)
					break
				case NotificationTypeChoices.NEW_MEMBER:
					await this.mailService.sendWelcomeEmail(
						{ firstName: user.firstName, email: user.email },
						year,
					)
					break
				case NotificationTypeChoices.MATCH_PLAY:
					await this.mailService.sendMatchPlayEmail(
						{ firstName: user.firstName, email: user.email },
						year,
					)
					break
				case NotificationTypeChoices.UPDATED_REGISTRATION:
					await this.mailService.sendRegistrationUpdate(user, event, registration, payment)
					void this.logRegistrationUpdate(registration, payment)
					break
				case NotificationTypeChoices.SIGNUP_CONFIRMATION:
					await this.mailService.sendRegistrationConfirmation(user, event, registration, payment)
					break
				case NotificationTypeChoices.ADMIN:
					// The admin flows take care of notifications
					this.logger.log(`No email sent for admin payment ${payment.id} to ${user.email}.`)
					break
				default:
					this.logger.warn(`Missing notification type for payment ${payment.id} to ${user.email}.`)
			}

			this.logger.log(`Confirmation email sent for payment ${payment.id} to ${user.email}.`)
		} catch (error) {
			const wrapped = wrapError(error, `sendConfirmationEmail for payment ${paymentId}`)
			this.logger.error({ message: wrapped.message, cause: wrapped.cause, stack: wrapped.stack })
		}
	}

	private async logRegistrationUpdate(
		registration: CompleteRegistration,
		payment: CompletePayment,
	): Promise<void> {
		const paymentSlotIds = new Set(payment.details.map((d) => d.registrationSlotId))
		const relevantSlots = registration.slots.filter((slot) => paymentSlotIds.has(slot.id))

		const players = relevantSlots.map((slot) => ({
			name: `${slot.player.firstName} ${slot.player.lastName}`,
			fees: slot.fees
				.filter((fee) => fee.paymentId === payment.id)
				.map((fee) => ({
					name: fee.eventFee.feeType.name,
					amount: fee.amount,
				})),
		}))

		const startInfo = await this.changeLogService.resolveStartInfo(registration.id, payment.eventId)

		void this.changeLogService.log({
			eventId: payment.eventId,
			registrationId: registration.id,
			action: "update_fees",
			actorId: payment.userId,
			isAdmin: false,
			details: { players, ...startInfo },
		})
	}
}
