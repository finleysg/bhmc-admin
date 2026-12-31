import { Inject, Injectable, Logger } from "@nestjs/common"
import { ConfigService } from "@nestjs/config"
import { render } from "@react-email/render"
import {
	formatCurrency,
	eventUrl as getEventUrl,
	getOptionalFees,
	getRequiredFees,
	getStart,
} from "@repo/domain/functions"
import { wrapError } from "../common/errors"
import {
	type AddPlayersPayment,
	ClubEvent,
	CompletePayment,
	AuthUser,
	Player,
	CompleteRegistration,
	EventTypeChoices,
} from "@repo/domain/types"
import * as nodemailer from "nodemailer"
import mailgunTransport from "nodemailer-mailgun-transport"
import type { ReactElement } from "react"

import {
	AccountActivationEmail,
	AdminRegistrationNotificationEmail,
	ContactMessageEmail,
	MatchPlayEmail,
	OrphanedPaymentAlertEmail,
	PasswordResetEmail,
	PayoutNotificationEmail,
	PlayerMoveNotificationEmail,
	PlayerReplacementNotificationEmail,
	PlayerSwapNotificationEmail,
	RefundNotificationEmail,
	RegistrationConfirmationEmail,
	RegistrationUpdateEmail,
	StalePaymentNotificationEmail,
	UnrecordedPaymentAlertEmail,
	WelcomeEmail,
} from "./templates"
import { WelcomeBackEmail } from "./templates/welcome-back-email"
import { WelcomeHonoraryEmail } from "./templates/welcome-honorary-email"

/** What players an admin adds are told when no online payment is requested. */
const PAYMENT_NOTES: Record<Exclude<AddPlayersPayment, "request">, string> = {
	paid: "These fees have been paid. You don't owe anything for them.",
	later: "These fees haven't been paid yet. Please be ready to pay them at the event.",
	waived: "The club is covering these fees. You don't owe anything for them.",
}

export interface SendEmailOptions {
	to: string | string[]
	cc?: string | string[]
	replyTo?: string
	subject: string
	template: ReactElement
}

@Injectable()
export class MailService {
	private readonly logger = new Logger(MailService.name)
	private transporter: nodemailer.Transporter<{ messageId: string }>
	private readonly fromAddress: string

	constructor(@Inject(ConfigService) private configService: ConfigService) {
		this.fromAddress = this.configService.getOrThrow<string>("MAIL_FROM")
		const nodeEnv = this.configService.get<string>("NODE_ENV")

		if (nodeEnv === "development") {
			// SMTP for mailpit
			this.transporter = nodemailer.createTransport({
				host: this.configService.getOrThrow<string>("MAIL_HOST"),
				port: this.configService.getOrThrow<number>("MAIL_PORT"),
				secure: this.configService.get<boolean>("MAIL_SECURE") || false,
			})
		} else {
			// Mailgun for production
			this.transporter = nodemailer.createTransport(
				mailgunTransport({
					auth: {
						api_key: this.configService.getOrThrow<string>("MAILGUN_API_KEY"),
						domain: this.configService.getOrThrow<string>("MAILGUN_SENDER_DOMAIN"),
					},
				}),
			)
		}
	}

	async sendEmail(options: SendEmailOptions): Promise<void> {
		try {
			const { to, cc, replyTo, subject, template } = options

			// Render React template to HTML
			const html = await render(template)

			// Send email
			const mailOptions = {
				from: this.fromAddress,
				to: Array.isArray(to) ? to.join(",") : to,
				...(cc ? { cc: Array.isArray(cc) ? cc.join(",") : cc } : {}),
				...(replyTo ? { replyTo } : {}),
				subject,
				html,
			}

			const info = await this.transporter.sendMail(mailOptions)
			this.logger.log(`Email sent successfully: ${info.messageId}`)
		} catch (error) {
			const to = Array.isArray(options.to) ? options.to.join(",") : options.to
			const wrapped = wrapError(error, `sendEmail to ${to}`)
			this.logger.error({ message: wrapped.message, cause: wrapped.cause, stack: wrapped.stack })
			throw wrapped
		}
	}

	/** Sent from MAIL_FROM (the sender's address would fail SPF/DMARC); replies go to the sender. */
	async sendContactMessage(
		recipients: string[],
		message: { fullName: string; email: string; messageText: string },
	): Promise<void> {
		await this.sendEmail({
			to: recipients,
			replyTo: message.email,
			subject: `BHMC: Contact Us Message from ${message.fullName}`,
			template: ContactMessageEmail(message),
		})
	}

	/** `path` is the public site's activation page with its one-time link, e.g. activate/<uid>/<token>. */
	async sendAccountActivation(email: string, path: string): Promise<void> {
		const websiteUrl = this.configService.getOrThrow<string>("WEBSITE_URL")
		await this.sendEmail({
			to: email,
			subject: "BHMC Account Activation",
			template: AccountActivationEmail({ url: `${websiteUrl}/${path}` }),
		})
	}

	/** `path` is the public site's reset page with its one-time link, e.g. reset-password/<uid>/<token>. */
	async sendPasswordReset(email: string, path: string): Promise<void> {
		const websiteUrl = this.configService.getOrThrow<string>("WEBSITE_URL")
		await this.sendEmail({
			to: email,
			subject: "BHMC Password Reset Request",
			template: PasswordResetEmail({ url: `${websiteUrl}/${path}` }),
		})
	}

	async sendWelcomeEmail(player: Pick<Player, "firstName" | "email">, year: string): Promise<void> {
		const websiteUrl = this.configService.getOrThrow<string>("WEBSITE_URL")
		const accountUrl = `${websiteUrl}/my-account`

		await this.sendEmail({
			to: player.email,
			subject: "Welcome to the Bunker Hills Men's Club!",
			template: WelcomeEmail({ firstName: player.firstName, year, accountUrl }),
		})
	}

	async sendWelcomeBackEmail(
		player: Pick<Player, "firstName" | "email">,
		year: string,
	): Promise<void> {
		const websiteUrl = this.configService.getOrThrow<string>("WEBSITE_URL")
		const accountUrl = `${websiteUrl}/my-account`

		await this.sendEmail({
			to: player.email,
			subject: "It's Great to Have You Back!",
			template: WelcomeBackEmail({ firstName: player.firstName, year, accountUrl }),
		})
	}

	async sendWelcomeHonoraryEmail(
		player: Pick<Player, "firstName" | "email">,
		year: string,
		signedUpBy: string,
	): Promise<void> {
		const websiteUrl = this.configService.getOrThrow<string>("WEBSITE_URL")
		const accountUrl = `${websiteUrl}/my-account`

		await this.sendEmail({
			to: player.email,
			subject: "It's Great to Have You Back!",
			template: WelcomeHonoraryEmail({ firstName: player.firstName, year, accountUrl, signedUpBy }),
		})
	}

	async sendMatchPlayEmail(
		player: Pick<Player, "firstName" | "email">,
		year: string,
	): Promise<void> {
		const websiteUrl = this.configService.getOrThrow<string>("WEBSITE_URL")
		const matchplayUrl = `${websiteUrl}/match-play`

		await this.sendEmail({
			to: player.email,
			subject: `${year} Season Long Match Play Registration`,
			template: MatchPlayEmail({ firstName: player.firstName, year, matchplayUrl }),
		})
	}

	async sendRegistrationConfirmation(
		user: AuthUser,
		event: ClubEvent,
		registration: CompleteRegistration,
		payment: CompletePayment,
	): Promise<void> {
		const { emailProps, otherRecipients } = this.buildRegistrationEmailData(
			user,
			event,
			registration,
			payment,
		)

		await this.sendEmail({
			to: user.email,
			subject: `Registration Confirmation: ${event.name}`,
			template: RegistrationConfirmationEmail({
				...emailProps,
				paymentConfirmationCode: payment.paymentAmount > 0 ? payment.paymentCode : undefined,
			}),
		})

		if (otherRecipients.length > 0) {
			await this.sendEmail({
				to: otherRecipients,
				subject: `Registration Confirmation: ${event.name}`,
				template: RegistrationConfirmationEmail(emailProps),
			})
		}
	}

	async sendRegistrationUpdate(
		user: AuthUser,
		event: ClubEvent,
		registration: CompleteRegistration,
		payment: CompletePayment,
	): Promise<void> {
		const { emailProps, otherRecipients } = this.buildRegistrationEmailData(
			user,
			event,
			registration,
			payment,
		)

		await this.sendEmail({
			to: user.email,
			subject: `Registration Update: ${event.name}`,
			template: RegistrationUpdateEmail({
				...emailProps,
				paymentConfirmationCode: payment.paymentAmount > 0 ? payment.paymentCode : undefined,
			}),
		})

		if (otherRecipients.length > 0) {
			await this.sendEmail({
				to: otherRecipients,
				subject: `Registration Update: ${event.name}`,
				template: RegistrationUpdateEmail(emailProps),
			})
		}
	}

	private buildRegistrationEmailData(
		user: AuthUser,
		event: ClubEvent,
		registration: CompleteRegistration,
		payment: CompletePayment,
	) {
		const websiteUrl = this.configService.getOrThrow<string>("WEBSITE_URL")
		const eventUrl = `${websiteUrl}${getEventUrl(event)}`
		const startValue = registration.course
			? getStart(event, registration.slots[0], registration.course.holes)
			: undefined
		const eventHoleOrStart =
			startValue === "N/A" || !startValue ? undefined : `${registration.course!.name} ${startValue}`

		// Build a set of slot IDs that have fees in this payment
		const paymentSlotIds = new Set(payment.details.map((d) => d.registrationSlotId))

		// Only include slots with fees in this payment. A free sign-up may have none: include everyone.
		const relevantSlots = registration.slots.filter(
			(slot) => paymentSlotIds.size === 0 || paymentSlotIds.has(slot.id),
		)

		const players = relevantSlots.map((slot) => ({
			name: `${slot.player.firstName} ${slot.player.lastName}`,
			email: slot.player.email,
			fees: slot.fees
				.filter((fee) => fee.paymentId === payment.id)
				.map((fee) => ({
					description: fee.eventFee.feeType.name,
					amount: formatCurrency(fee.amount),
				})),
		}))

		const emailProps = {
			userName: registration.signedUpBy,
			eventName: event.name,
			eventUrl,
			eventDate: new Date(event.startDate).toLocaleDateString("en-US", {
				weekday: "long",
				month: "long",
				day: "numeric",
				year: "numeric",
			}),
			eventHoleOrStart,
			requiredFees: formatCurrency(getRequiredFees(payment)),
			optionalFees: formatCurrency(getOptionalFees(payment)),
			transactionFees: formatCurrency(payment.transactionFee),
			totalFees: formatCurrency(payment.paymentAmount + payment.transactionFee),
			players,
		}

		const otherRecipients = relevantSlots
			.map((slot) => slot.player.email)
			.filter((email) => email !== user.email)

		return { emailProps, otherRecipients }
	}

	async sendRefundNotification(
		email: string,
		userName: string,
		event: ClubEvent,
		refundAmount: number,
		refundCode: string,
	): Promise<void> {
		const websiteUrl = this.configService.getOrThrow<string>("WEBSITE_URL")
		const eventUrl = `${websiteUrl}${getEventUrl(event)}`

		const eventDate = new Date(event.startDate).toLocaleDateString("en-US", {
			weekday: "long",
			month: "long",
			day: "numeric",
			year: "numeric",
		})

		await this.sendEmail({
			to: email,
			subject: `Refund Notification: ${event.name}`,
			template: RefundNotificationEmail({
				userName,
				eventName: event.name,
				eventUrl,
				eventDate,
				totalRefund: formatCurrency(refundAmount),
				refundConfirmationCode: refundCode,
			}),
		})
	}

	async sendAdminRegistrationNotification(
		event: ClubEvent,
		registration: CompleteRegistration,
		paymentId: number,
		paymentUserEmail: string,
		payment: AddPlayersPayment,
		returningPlayerIds: number[],
	): Promise<void> {
		const websiteUrl = this.configService.getOrThrow<string>("WEBSITE_URL")
		const paymentUrl = `${websiteUrl}/registration/${registration.id}/payment/${paymentId}`
		const accountUrl = `${websiteUrl}/my-account`

		this.logger.log(
			`Preparing email notification with paymentUrl: ${paymentUrl}, payment = ${payment}.`,
		)

		const requested = payment === "request"

		// SEASON_REGISTRATION: send welcome emails
		if (event.eventType === EventTypeChoices.SEASON_REGISTRATION) {
			const year = new Date(event.startDate).getFullYear().toString()
			const dues = {
				paymentUrl: requested ? paymentUrl : undefined,
				duesOwed: payment === "later",
			}

			for (const slot of registration.slots) {
				const player = slot.player
				const isReturning = returningPlayerIds.includes(player.id)

				try {
					if (payment === "waived") {
						// Honorary/board member - no payment required
						this.logger.log(`Sending honorary welcome email to ${player.email}.`)
						await this.sendEmail({
							to: player.email,
							subject: "It's Great to Have You Back!",
							template: WelcomeHonoraryEmail({
								firstName: player.firstName,
								year,
								accountUrl,
								signedUpBy: registration.signedUpBy,
							}),
						})
					} else if (isReturning) {
						// Returning member
						this.logger.log(`Sending returning member welcome email to ${player.email}.`)
						await this.sendEmail({
							to: player.email,
							subject: "It's Great to Have You Back!",
							template: WelcomeBackEmail({
								firstName: player.firstName,
								year,
								accountUrl,
								...dues,
							}),
						})
					} else {
						// New member
						this.logger.log(`Sending new member welcome email to ${player.email}.`)
						await this.sendEmail({
							to: player.email,
							subject: "Welcome to the Bunker Hills Men's Club!",
							template: WelcomeEmail({
								firstName: player.firstName,
								year,
								accountUrl,
								...dues,
							}),
						})
					}
				} catch (error) {
					this.logger.error(
						`Failed to send welcome email to ${player.email}: ${error instanceof Error ? error.message : "Unknown error"}`,
					)
				}
			}
			return
		}

		// Non-SEASON_REGISTRATION: send admin registration notification
		const eventUrl = `${websiteUrl}${getEventUrl(event)}`
		const startValue = registration.course
			? getStart(event, registration.slots[0], registration.course.holes)
			: undefined
		const eventHoleOrStart =
			startValue === "N/A" || !startValue ? undefined : `${registration.course!.name} ${startValue}`

		const players = registration.slots.map((slot) => ({
			name: `${slot.player.firstName} ${slot.player.lastName}`,
			email: slot.player.email,
			fees: slot.fees.map((fee) => ({
				description: fee.eventFee.feeType.name,
				amount: formatCurrency(fee.amount),
			})),
		}))

		const requiredFees = registration.slots.reduce(
			(sum, slot) =>
				sum + slot.fees.filter((f) => f.eventFee?.isRequired).reduce((s, f) => s + f.amount, 0),
			0,
		)
		const optionalFees = registration.slots.reduce(
			(sum, slot) =>
				sum + slot.fees.filter((f) => !f.eventFee?.isRequired).reduce((s, f) => s + f.amount, 0),
			0,
		)
		const totalFees = requiredFees + optionalFees
		// Only an online payment has a transaction fee.
		const transactionFee = requested ? totalFees * 0.03 : 0

		const emailProps = {
			eventName: event.name,
			eventUrl,
			eventDate: new Date(event.startDate).toLocaleDateString("en-US", {
				weekday: "long",
				month: "long",
				day: "numeric",
				year: "numeric",
			}),
			eventHoleOrStart,
			requiredFees: formatCurrency(requiredFees),
			optionalFees: formatCurrency(optionalFees),
			transactionFees: requested ? formatCurrency(transactionFee) : undefined,
			totalFees: formatCurrency(totalFees + transactionFee),
			paymentNote: requested ? undefined : PAYMENT_NOTES[payment],
			players,
		}

		// Send to each player individually
		for (const slot of registration.slots) {
			const recipientEmail = slot.player.email
			const recipientName = slot.player.firstName
			const isPaymentPlayer = recipientEmail === paymentUserEmail

			try {
				this.logger.log(`Sending notification email to ${recipientEmail}.`)
				await this.sendEmail({
					to: recipientEmail,
					subject: `Event Registration: ${event.name}`,
					template: AdminRegistrationNotificationEmail({
						...emailProps,
						recipientName,
						paymentUrl: isPaymentPlayer && requested ? paymentUrl : undefined,
					}),
				})
			} catch (error) {
				this.logger.error(
					`Failed to send admin registration email to ${recipientEmail}: ${error instanceof Error ? error.message : "Unknown error"}`,
				)
				// Continue sending to other players
			}
		}
	}

	async sendPlayerReplacementNotification(
		player: Pick<Player, "firstName" | "email">,
		event: ClubEvent,
		registration: CompleteRegistration,
		greenFeeDifference?: number,
		paymentId?: number,
	): Promise<void> {
		const websiteUrl = this.configService.getOrThrow<string>("WEBSITE_URL")
		const eventUrl = `${websiteUrl}${getEventUrl(event)}`
		const paymentUrl = paymentId
			? `${websiteUrl}/registration/${registration.id}/payment/${paymentId}`
			: undefined

		const startValue = registration.course
			? getStart(event, registration.slots[0], registration.course.holes)
			: undefined
		const eventHoleOrStart =
			startValue === "N/A" || !startValue ? undefined : `${registration.course!.name} ${startValue}`

		const eventDate = new Date(event.startDate).toLocaleDateString("en-US", {
			weekday: "long",
			month: "long",
			day: "numeric",
			year: "numeric",
		})

		await this.sendEmail({
			to: player.email,
			subject: `Replacement Player Registration: ${event.name}`,
			template: PlayerReplacementNotificationEmail({
				recipientName: player.firstName,
				eventName: event.name,
				eventUrl,
				eventDate,
				eventHoleOrStart,
				greenFeeDifference,
				paymentUrl:
					greenFeeDifference !== undefined && greenFeeDifference > 0 ? paymentUrl : undefined,
			}),
		})
	}

	async sendSwapNotification(
		player: Pick<Player, "firstName" | "email">,
		swappedWithName: string,
		event: ClubEvent,
		newStartInfo: string,
	): Promise<void> {
		const eventDate = new Date(event.startDate).toLocaleDateString("en-US", {
			weekday: "long",
			month: "long",
			day: "numeric",
			year: "numeric",
		})

		await this.sendEmail({
			to: player.email,
			subject: "Tee Time Swap Notification",
			template: PlayerSwapNotificationEmail({
				recipientName: player.firstName,
				swappedWithName,
				eventName: event.name,
				eventDate,
				newStartInfo,
			}),
		})
	}

	async sendMoveNotification(
		players: Pick<Player, "firstName" | "email">[],
		event: ClubEvent,
		previousStart: string,
		newStart: string,
	): Promise<void> {
		if (players.length === 0) return

		const eventDate = new Date(event.startDate).toLocaleDateString("en-US", {
			weekday: "long",
			month: "long",
			day: "numeric",
			year: "numeric",
		})

		const ccEmails = players.slice(1).map((p) => p.email)

		await this.sendEmail({
			to: players[0].email,
			...(ccEmails.length > 0 ? { cc: ccEmails } : {}),
			subject: `Tee Time Change: ${event.name}`,
			template: PlayerMoveNotificationEmail({
				eventName: event.name,
				eventDate,
				previousStart,
				newStart,
			}),
		})
	}

	async sendPayoutNotification(
		eventName: string,
		eventDate: string,
		payouts: {
			playerName: string
			playerEmail: string
			payoutType: string
			totalAmount: number
		}[],
	): Promise<void> {
		for (const payout of payouts) {
			try {
				await this.sendEmail({
					to: payout.playerEmail,
					subject: `Payout Notification: ${eventName}`,
					template: PayoutNotificationEmail({
						recipientName: payout.playerName,
						eventName,
						eventDate,
						payoutType: payout.payoutType,
						totalAmount: formatCurrency(payout.totalAmount),
					}),
				})
			} catch (error) {
				this.logger.error(
					`Failed to send payout notification to ${payout.playerEmail}: ${error instanceof Error ? error.message : "Unknown error"}`,
				)
			}
		}
	}

	async sendStalePaymentNotification(
		recipients: string[],
		details: {
			eventName: string
			eventDate: string
			registrationDate: string
			registrationId: number
			players: string[]
			paymentCode: string | null
		},
	): Promise<void> {
		await this.sendEmail({
			to: recipients,
			subject: `Failed Payment Alert: ${details.eventName}`,
			template: StalePaymentNotificationEmail(details),
		})
	}

	async sendOrphanedPaymentAlert(
		recipients: string[],
		details: {
			registrationId: number
			paymentId: number
			paymentCode: string | null
		},
	): Promise<void> {
		await this.sendEmail({
			to: recipients,
			subject: `Orphaned Payment Alert: registration ${details.registrationId}`,
			template: OrphanedPaymentAlertEmail({
				...details,
				detectedAt: new Date().toISOString(),
			}),
		})
	}

	async sendUnrecordedPaymentAlert(
		recipients: string[],
		details: {
			eventName: string
			players: string[]
			registrationId: number
			paymentId: number
			paymentCode: string
		},
	): Promise<void> {
		await this.sendEmail({
			to: recipients,
			subject: `Unrecorded Payment Alert: ${details.eventName}`,
			template: UnrecordedPaymentAlertEmail(details),
		})
	}
}
