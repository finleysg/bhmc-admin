import {
	BadRequestException,
	ConflictException,
	ForbiddenException,
	Inject,
	Injectable,
	NotFoundException,
} from "@nestjs/common"
import { eq } from "drizzle-orm"

import { getAmount } from "@repo/domain/functions"
import { NotificationTypeChoices, RegistrationStatusChoices } from "@repo/domain/types"

import {
	DrizzleService,
	payment,
	registration,
	registrationFee,
	registrationSlot,
	toDbString,
} from "../../database"
import { EventsService } from "../../events"
import { StripeService } from "../../stripe/stripe.service"
import { closePaymentIntent } from "../close-payment-intent"
import { PaymentNotFoundError } from "../errors/registration.errors"
import { isPaymentIntentId } from "../inspector/stripe-check"
import { toPlayer } from "../mappers"
import { EventPlayerRepository } from "../players/event-player.repository"
import { PaymentsRepository } from "../repositories/payments.repository"
import { RegistrationBroadcastService } from "./registration-broadcast.service"
import { SignUpConfirmationService } from "./sign-up-confirmation.service"

/** The code of a member's payment with nothing to pay. */
const FREE = "Free"

const HELD: string[] = [
	RegistrationStatusChoices.PENDING,
	RegistrationStatusChoices.AWAITING_PAYMENT,
]

/** Completes a member's sign-up, or change to one, when nothing is due. Stripe is not involved. */
@Injectable()
export class FreeSignUpService {
	constructor(
		@Inject(DrizzleService) private readonly drizzle: DrizzleService,
		@Inject(PaymentsRepository) private readonly payments: PaymentsRepository,
		@Inject(EventPlayerRepository) private readonly players: EventPlayerRepository,
		@Inject(EventsService) private readonly events: EventsService,
		@Inject(StripeService) private readonly stripe: StripeService,
		@Inject(RegistrationBroadcastService) private readonly broadcast: RegistrationBroadcastService,
		@Inject(SignUpConfirmationService) private readonly confirmations: SignUpConfirmationService,
	) {}

	/**
	 * Reserves the group's held spots and confirms the payment. What is due comes from the event's
	 * fees: the required ones for each player held, and those chosen on the payment. Refused when
	 * that is more than $0.
	 */
	async complete(
		paymentId: number,
		registrationId: number,
		user: { id: number; playerId: number },
	): Promise<void> {
		const found = await this.payments.findPaymentById(paymentId)
		if (!found) throw new PaymentNotFoundError(paymentId)
		if (found.userId !== user.id) {
			throw new ForbiddenException("Cannot complete a payment you do not own")
		}
		const event = await this.events.getCompleteClubEventById(found.eventId, false)

		const result = await this.drizzle.db.transaction(async (tx) => {
			const [group] = await this.players.lockRegistrations(tx, [registrationId])
			const slots = await this.players.lockSlotsOfRegistration(tx, registrationId)
			if (group?.eventId !== event.id || !slots.some((s) => s.playerId === user.playerId)) {
				throw new NotFoundException("Your registration was not found. It may have timed out.")
			}
			const chosen = await tx
				.select()
				.from(registrationFee)
				.where(eq(registrationFee.paymentId, paymentId))
				.for("update")
			const [current] = await tx
				.select()
				.from(payment)
				.where(eq(payment.id, paymentId))
				.for("update")
			if (!current) throw new PaymentNotFoundError(paymentId)
			// A free one may be confirmed again: the member retried after losing our answer.
			if (current.confirmed && current.paymentCode !== FREE) {
				throw new ConflictException("This payment has already been confirmed")
			}

			const held = slots.filter((s) => HELD.includes(s.status) && s.playerId !== null)
			if (held.length === 0 && chosen.length === 0) {
				// A change to a sign-up that changed nothing.
				if (!current.confirmed) await tx.delete(payment).where(eq(payment.id, paymentId))
				return { confirmed: false }
			}

			const players = await this.players.findPlayers([
				...new Set(slots.flatMap((s) => s.playerId ?? [])),
			])
			const amountOf = (slotId: number | null, eventFeeId: number) => {
				const slot = slots.find((s) => s.id === slotId)
				const player = players.find((p) => p.id === slot?.playerId)
				const fee = event.eventFees.find((f) => f.id === eventFeeId)
				if (!slot || !player || !fee) {
					throw new ConflictException("Your registration changed. Reload the page and try again.")
				}
				return (
					event.sessions
						?.find((s) => s.id === slot.sessionId)
						?.feeOverrides.find((o) => o.eventFeeId === eventFeeId)?.amount ??
					getAmount(fee, toPlayer(player), new Date(event.startDate))
				)
			}
			const required = event.eventFees.filter((f) => f.isRequired)
			const due = [
				...held.flatMap((s) => required.map((f) => amountOf(s.id, f.id))),
				...chosen.flatMap((f) => [amountOf(f.registrationSlotId, f.eventFeeId), Number(f.amount)]),
			]
			if (due.some((amount) => amount > 0)) {
				throw new BadRequestException(
					"This registration has fees to pay. Reload the page and try again.",
				)
			}

			// The member started paying, went back, and took off what they were paying for.
			if (
				isPaymentIntentId(current.paymentCode) &&
				!(await closePaymentIntent(this.stripe, current.paymentCode))
			) {
				throw new ConflictException("Your payment is being processed. Check back in a minute.")
			}

			if (held.length > 0) {
				await tx
					.update(registrationSlot)
					.set({ status: RegistrationStatusChoices.RESERVED })
					.where(eq(registrationSlot.registrationId, registrationId))
			}
			await tx
				.update(registration)
				.set({ expires: null })
				.where(eq(registration.id, registrationId))
			const empty = slots.filter((s) => s.playerId === null).map((s) => s.id)
			if (event.canChoose) await this.players.freeSlots(tx, empty)
			else await this.players.deleteSlots(tx, empty)

			// With no required fee on it, a first sign-up's payment looks like an update.
			const isNew = held.length > 0 && !slots.some((s) => !HELD.includes(s.status))
			await tx
				.update(payment)
				.set({
					paymentCode: FREE,
					paymentKey: null,
					paymentAmount: "0.00",
					transactionFee: "0.00",
					confirmed: 1,
					confirmDate: toDbString(new Date()),
					...(isNew && current.notificationType === NotificationTypeChoices.UPDATED_REGISTRATION
						? { notificationType: NotificationTypeChoices.SIGNUP_CONFIRMATION }
						: {}),
				})
				.where(eq(payment.id, paymentId))
			await tx
				.update(registrationFee)
				.set({ isPaid: 1 })
				.where(eq(registrationFee.paymentId, paymentId))
			return { confirmed: !current.confirmed }
		})

		if (!result.confirmed) return
		if (event.canChoose) this.broadcast.notifyChange(event.id)
		await this.confirmations.send(registrationId, paymentId)
	}
}
