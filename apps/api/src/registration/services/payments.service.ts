import {
	BadRequestException,
	ConflictException,
	ForbiddenException,
	Inject,
	Injectable,
	Logger,
	NotFoundException,
} from "@nestjs/common"

import { calculateAmountDue, deriveNotificationType } from "@repo/domain/functions"
import {
	AmountDue,
	Payment,
	RegistrationStatusChoices,
	CreatePaymentRequest,
	PaymentDetailRequest,
	UpdatePaymentRequest,
	PaymentWithDetails,
} from "@repo/domain/types"

import { authUser, toDbString, DrizzleService, type RegistrationSlotRow } from "../../database"
import { eq } from "drizzle-orm"
import { EventsService } from "../../events"
import { StripeService } from "../../stripe/stripe.service"

import {
	OrphanedRegistrationError,
	PaymentNotFoundError,
	SpotsReleasedError,
} from "../errors/registration.errors"
import { isPaymentIntentId } from "../inspector/stripe-check"
import { toPayment, toPaymentWithDetails, toRegistrationFee } from "../mappers"
import { PaymentsRepository } from "../repositories/payments.repository"
import { RegistrationRepository } from "../repositories/registration.repository"
import { RegistrationBroadcastService } from "./registration-broadcast.service"
import { CleanupService } from "./cleanup.service"
import Stripe from "stripe"

@Injectable()
export class PaymentsService {
	private readonly logger = new Logger(PaymentsService.name)

	constructor(
		@Inject(PaymentsRepository) private readonly paymentRepository: PaymentsRepository,
		@Inject(RegistrationRepository) private readonly registrationRepository: RegistrationRepository,
		@Inject(EventsService) private readonly events: EventsService,
		@Inject(StripeService) private readonly stripe: StripeService,
		@Inject(DrizzleService) private readonly drizzle: DrizzleService,
		@Inject(RegistrationBroadcastService) private readonly broadcast: RegistrationBroadcastService,
		@Inject(CleanupService) private readonly slotCleanup: CleanupService,
	) {}

	/**
	 * Find paid registration fees linked to the given slot IDs.
	 */
	async findPaidFeesBySlotIds(slotIds: number[]): Promise<{ id: number; paymentId: number }[]> {
		return this.paymentRepository.findPaidFeesBySlotIds(slotIds)
	}

	/**
	 * Get a payment by ID.
	 */
	async findPaymentById(paymentId: number): Promise<Payment | null> {
		const row = await this.paymentRepository.findPaymentById(paymentId)
		return row ? toPayment(row) : null
	}

	/**
	 * Find all payments tied to a registration (via its slots' fees).
	 * Used by the cancel/cleanup paths to detect in-flight or captured Stripe payments.
	 */
	async findPaymentsForRegistration(registrationId: number): Promise<Payment[]> {
		const rows = await this.paymentRepository.findPaymentsForRegistration(registrationId)
		return rows.map(toPayment)
	}

	/** Payments with a fee for any of these slots. */
	async findPaymentsForSlots(slotIds: number[]): Promise<Payment[]> {
		const rows = await this.paymentRepository.findPaymentsForSlots(slotIds)
		return rows.map(toPayment)
	}

	/**
	 * Create a payment record with registration fees.
	 * TODO: wrap in transaction.
	 */
	async createPayment(data: CreatePaymentRequest): Promise<PaymentWithDetails> {
		const { subtotal, transactionFee } = this.calculatePaymentTotal(data.paymentDetails)

		// Derive notification type from event/player context
		const eventFees = await this.events.getEventFeesByEventId(data.eventId)
		const player = await this.registrationRepository.findPlayerByUserId(data.userId)

		const requiredFeeIds = new Set(eventFees.filter((f) => f.isRequired).map((f) => f.id))
		const hasRequiredFees = data.paymentDetails.some((d) => requiredFeeIds.has(d.eventFeeId))

		const notificationType = deriveNotificationType(
			data.eventType,
			player?.lastSeason ?? null,
			hasRequiredFees,
			new Date(),
			data.isUpdate,
		)
		this.logger.log(
			`Derived a notification type of ${notificationType} for event type ${data.eventType}`,
		)

		const paymentId = await this.paymentRepository.createPayment({
			eventId: data.eventId,
			userId: data.userId,
			notificationType,
			paymentAmount: subtotal.toFixed(2),
			transactionFee: transactionFee.toFixed(2),
			paymentDate: toDbString(new Date()),
			confirmed: 0,
			paymentCode: "pending",
		})

		// Create registration fee records
		for (const detail of data.paymentDetails) {
			await this.paymentRepository.createPaymentDetail({
				eventFeeId: detail.eventFeeId,
				registrationSlotId: detail.registrationSlotId,
				paymentId,
				amount: detail.amount.toFixed(2),
				isPaid: 0,
			})
		}

		const result = await this.paymentRepository.findPaymentWithDetailsById(paymentId)
		return toPaymentWithDetails(result!)
	}

	/**
	 * Update an existing payment record with new details.
	 * TODO: wrap in transaction.
	 */
	async updatePayment(paymentId: number, data: UpdatePaymentRequest): Promise<PaymentWithDetails> {
		const payment = await this.paymentRepository.findPaymentById(paymentId)
		if (!payment) {
			throw new PaymentNotFoundError(paymentId)
		}

		// Delete existing fees
		await this.paymentRepository.deletePaymentDetailsByPayment(paymentId)

		const { subtotal, transactionFee } = this.calculatePaymentTotal(data.paymentDetails)

		// Derive notification type from event/player context
		const event = await this.events.getCompleteClubEventById(data.eventId, false)
		const player = await this.registrationRepository.findPlayerByUserId(data.userId)

		const requiredFeeIds = new Set(event.eventFees.filter((f) => f.isRequired).map((f) => f.id))
		const hasRequiredFees = data.paymentDetails.some((d) => requiredFeeIds.has(d.eventFeeId))

		const notificationType = deriveNotificationType(
			event.eventType,
			player?.lastSeason ?? null,
			hasRequiredFees,
		)

		// Update payment
		await this.paymentRepository.updatePayment(paymentId, {
			paymentAmount: subtotal.toFixed(2),
			transactionFee: transactionFee.toFixed(2),
			notificationType,
		})

		// Create new registration fee records
		for (const detail of data.paymentDetails) {
			await this.paymentRepository.createPaymentDetail({
				eventFeeId: detail.eventFeeId,
				registrationSlotId: detail.registrationSlotId,
				paymentId,
				amount: detail.amount.toFixed(2),
				isPaid: 0,
			})
		}

		const result = await this.paymentRepository.findPaymentWithDetailsById(paymentId)
		return toPaymentWithDetails(result!)
	}

	/**
	 * Typically because a registration is being cancelled or cleaned up (expired)
	 * @param paymentId
	 */
	async deletePaymentAndFees(paymentId: number): Promise<void> {
		await this.paymentRepository.deletePaymentDetailsByPayment(paymentId)
		await this.paymentRepository.deletePayment(paymentId)
	}

	/**
	 * Delete all payments and their fees for a registration.
	 * Used when cleaning up stale registrations.
	 */
	async deletePaymentsForRegistration(registrationId: number): Promise<void> {
		const payments = await this.paymentRepository.findPaymentsForRegistration(registrationId)
		for (const p of payments) {
			if (p.confirmed || p.paymentCode !== "pending") {
				this.logger.warn(
					`Skipping deletion of payment ${p.id} for registration ${registrationId}: ` +
						`confirmed=${p.confirmed}, paymentCode=${p.paymentCode}`,
				)
				continue
			}
			await this.deletePaymentAndFees(p.id)
		}
	}

	/**
	 * Get the Stripe amount (in cents) for a payment including fees.
	 */
	async getStripeAmount(paymentId: number): Promise<{ amountCents: number; amountDue: AmountDue }> {
		const payment = await this.paymentRepository.findPaymentById(paymentId)
		if (!payment) {
			throw new PaymentNotFoundError(paymentId)
		}

		const feeRows = await this.paymentRepository.findPaymentDetailsByPayment(paymentId)
		const fees = feeRows.map(toRegistrationFee)
		const amountDue = calculateAmountDue(fees.map((f) => f.amount))

		return {
			amountCents: Math.round(amountDue.total * 100),
			amountDue,
		}
	}

	/**
	 * Create a Stripe PaymentIntent and transition to AWAITING_PAYMENT. A payment already started
	 * and not finished (a declined card, say) keeps its PaymentIntent, so it can't be paid twice.
	 */
	async createPaymentIntent(
		paymentId: number,
		eventId: number,
		registrationId: number,
	): Promise<Stripe.PaymentIntent> {
		const payment = await this.paymentRepository.findPaymentById(paymentId)
		if (!payment) {
			throw new PaymentNotFoundError(paymentId)
		}

		await this.assertSpotsHeld(paymentId, registrationId)

		const started = isPaymentIntentId(payment.paymentCode)
			? await this.unfinishedStatus(payment.paymentCode)
			: null
		// Stripe only lets the amount be set before the payment is confirmed.
		const canRetry = started === "requires_payment_method" || started === "requires_confirmation"

		const event = await this.events.getCompleteClubEventById(eventId, false)
		const { amountCents, amountDue } = await this.getStripeAmount(paymentId)

		// Update payment with calculated amounts
		await this.paymentRepository.updatePayment(paymentId, {
			paymentAmount: amountDue.subtotal.toFixed(2),
			transactionFee: amountDue.transactionFee.toFixed(2),
			// The PaymentIntent keeps its first start time, and StalePaymentService goes by the later
			// of the two: a retry must not be ended as abandoned.
			...(canRetry ? { paymentDate: toDbString(new Date()) } : {}),
		})

		if (canRetry) {
			const intent = await this.stripe.updatePaymentIntentAmount(payment.paymentCode, amountCents)
			// The first try ended a member's own time limit already; a payment request still has its own.
			await this.paymentProcessing(registrationId, eventId, { paymentId, keepExpiry: true })
			return intent
		}

		// A try left waiting on the member (a bank's check they walked away from) can't take a new
		// amount. It is ended, so it can't be paid as well as the one that replaces it.
		if (started !== null) await this.stripe.cancelPaymentIntent(payment.paymentCode)

		// Get user for description and player for Stripe customer
		let userName = "Unknown"
		let email: string | undefined
		let stripeCustomerId: string | undefined
		const [user] = await this.drizzle.db
			.select()
			.from(authUser)
			.where(eq(authUser.id, payment.userId))
			.limit(1)

		if (user) {
			userName = `${user.firstName} ${user.lastName}`
			email = user.email
		}

		// Get player's Stripe customer ID if they have one
		const player = await this.registrationRepository.findPlayerByUserId(payment.userId)
		if (player?.stripeCustomerId) {
			stripeCustomerId = player.stripeCustomerId
		}

		const description = `Online payment for ${event.name} (${event.startDate}) by ${userName}`
		const result = await this.stripe.createPaymentIntent(
			amountCents,
			description,
			{
				eventId,
				registrationId,
				paymentId,
				userName,
				userEmail: email ?? "",
				eventName: event.name,
				eventStartDate: event.startDate,
			},
			stripeCustomerId,
			email,
		)

		// Store payment intent ID, unless the payment changed while Stripe created the intent
		const saved = await this.paymentRepository.updatePaymentIntent(
			paymentId,
			payment.paymentCode,
			result.id,
			result.client_secret!, // This was validated in the `createPaymentIntent` call
		)
		if (!saved) {
			try {
				await this.stripe.cancelPaymentIntent(result.id)
			} catch (error) {
				// Nobody has its client secret, so it can't be paid.
				this.logger.error(`Could not cancel unused payment intent ${result.id}`, error)
			}
			throw new ConflictException(
				"This payment just changed. Reload the page and try again, or contact the club.",
			)
		}

		// Transition slots to AWAITING_PAYMENT
		await this.paymentProcessing(registrationId, eventId, {
			paymentId,
			keepExpiry: payment.paymentCode.toLowerCase() === "requested",
		})

		return result
	}

	/**
	 * The status of a started PaymentIntent that wasn't paid, or null when it was canceled. Throws
	 * when it was paid, or the payment is being processed.
	 */
	private async unfinishedStatus(
		paymentIntentId: string,
	): Promise<Stripe.PaymentIntent.Status | null> {
		const { status } = await this.stripe.retrievePaymentIntent(paymentIntentId)
		if (status === "succeeded") {
			throw new BadRequestException("This payment has already been made")
		}
		if (status === "processing") {
			throw new BadRequestException(
				"This payment is being processed. There is no need to pay again.",
			)
		}
		return status === "canceled" ? null : status
	}

	/**
	 * Create or get a Stripe customer session for saved payment methods.
	 * Uses a row lock to prevent concurrent requests from creating duplicate customers.
	 */
	async createCustomerSession(
		email: string,
	): Promise<{ clientSecret: string; customerId: string }> {
		const customerId = await this.drizzle.db.transaction(async (tx) => {
			const lockedPlayer = await this.registrationRepository.findPlayerByEmail(email, tx)
			if (!lockedPlayer) {
				throw new Error(`No player found with email ${email}`)
			}

			if (lockedPlayer.stripeCustomerId) {
				return lockedPlayer.stripeCustomerId
			}

			const newCustomerId = await this.stripe.createCustomer(
				email,
				`${lockedPlayer.firstName} ${lockedPlayer.lastName}`,
			)
			await this.registrationRepository.updatePlayer(
				lockedPlayer.id,
				{ stripeCustomerId: newCustomerId },
				tx,
			)
			return newCustomerId
		})

		const clientSecret = await this.stripe.createCustomerSession(customerId)

		return { clientSecret, customerId }
	}

	/** Refuses to take money for a slot that was released, and may be someone else's by now. */
	private async assertSpotsHeld(paymentId: number, registrationId: number): Promise<void> {
		const fees = await this.paymentRepository.findPaymentDetailsByPayment(paymentId)
		const slots =
			await this.registrationRepository.findRegistrationSlotsByRegistrationId(registrationId)
		const held = new Set(slots.map((s) => s.id))
		if (fees.some((f) => f.registrationSlotId !== null && !held.has(f.registrationSlotId))) {
			throw new SpotsReleasedError()
		}
	}

	/**
	 * The slots a payment pays for. A first sign-up's payment is for the whole group. Once some of
	 * the group are Reserved, it is only for the slots it has fees for: another member may have
	 * added players who aren't paid for yet.
	 */
	private async slotsPaidBy<T extends Pick<RegistrationSlotRow, "id">>(
		paymentId: number,
		slots: T[],
		group: Pick<RegistrationSlotRow, "status">[],
	): Promise<T[]> {
		if (!group.some((s) => s.status === RegistrationStatusChoices.RESERVED)) return slots
		const fees = await this.paymentRepository.findPaymentDetailsByPayment(paymentId)
		return slots.filter((s) => fees.some((f) => f.registrationSlotId === s.id))
	}

	/**
	 * Transition slots from PENDING to AWAITING_PAYMENT: those `paymentId` pays for, when given. A
	 * payment request keeps the time limit the admin gave it (`keepExpiry`).
	 */
	async paymentProcessing(
		registrationId: number,
		eventId?: number,
		{ paymentId, keepExpiry = false }: { paymentId?: number; keepExpiry?: boolean } = {},
	): Promise<void> {
		const pending = await this.registrationRepository.findSlotsWithStatusByRegistration(
			registrationId,
			[RegistrationStatusChoices.PENDING],
		)
		const slots =
			paymentId === undefined
				? pending
				: await this.slotsPaidBy(
						paymentId,
						pending,
						await this.registrationRepository.findRegistrationSlotsByRegistrationId(registrationId),
					)

		if (slots.length === 0) return

		const slotIds = slots.map((s) => s.id)
		await this.registrationRepository.updateRegistrationSlots(slotIds, {
			status: RegistrationStatusChoices.AWAITING_PAYMENT,
		})

		// Clear expiry since payment is in progress, unless players it doesn't pay for are still held.
		// StalePaymentService releases it if abandoned.
		if (!keepExpiry && slots.length === pending.length) {
			await this.registrationRepository.updateRegistration(registrationId, { expires: null })
		}

		// Notify listeners for canChoose events
		if (eventId) {
			const event = await this.events.getEventById(eventId)
			if (event.canChoose) {
				this.broadcast.notifyChange(eventId)
			}
		}
	}

	/**
	 * Transition slots from AWAITING_PAYMENT to RESERVED.
	 * Called by webhook when payment succeeds.
	 */
	async paymentConfirmed(registrationId: number, paymentId: number): Promise<void> {
		const reg = await this.registrationRepository.findRegistrationById(registrationId)
		if (!reg) {
			throw new Error(
				`Inconceivable! No registration found for id ${registrationId} in the webhook flow.`,
			)
		}

		const slots =
			await this.registrationRepository.findRegistrationSlotsByRegistrationId(registrationId)

		// Not all slots may have been reserved. It's common for a user to over-select.
		const reservedSlots = await this.slotsPaidBy(
			paymentId,
			slots.filter(
				(slot) => slot.status === RegistrationStatusChoices.AWAITING_PAYMENT && slot.playerId,
			),
			slots,
		)

		// Tripwire: zero slots awaiting payment AND the registration was orphaned
		// (userId nulled by a cancel/cleanup path). Confirming silently here is the
		// duplicate-payment failure mode — the captured charge looks "successful" in
		// our DB but no slots are tied to it. Refuse so Stripe retries delivery and
		// ops can intervene from logs / the alert email sent by the webhook handler.
		if (reservedSlots.length === 0 && reg.userId === null) {
			this.logger.error(
				`ORPHANED PAYMENT: registration ${registrationId} has no AWAITING_PAYMENT slots ` +
					`and userId=null. Refusing to confirm payment ${paymentId}.`,
			)
			throw new OrphanedRegistrationError(registrationId, paymentId)
		}

		if (reservedSlots.length > 0) {
			const slotIds = reservedSlots.map((s) => s.id)
			await this.registrationRepository.updateRegistrationSlots(slotIds, {
				status: RegistrationStatusChoices.RESERVED,
			})
			// The hold is over, unless players this didn't pay for are still held. A payment request
			// still has its time limit.
			const stillHeld = slots.some(
				(s) => s.status === RegistrationStatusChoices.PENDING && s.playerId,
			)
			if (!stillHeld) {
				await this.registrationRepository.updateRegistration(registrationId, { expires: null })
			}
		}

		// Mark payment as confirmed
		await this.paymentRepository.updatePayment(paymentId, {
			confirmed: 1,
			confirmDate: toDbString(new Date()),
		})

		// Mark registration fees as paid
		const feeRows = await this.paymentRepository.findPaymentDetailsByPayment(paymentId)
		const feeIds = feeRows.map((f) => f.id)
		await this.paymentRepository.updatePaymentDetailStatus(feeIds, true)

		// Free up or remove slots with no player
		const event = await this.events.getEventById(reg.eventId)
		const stillAvailable = slots.filter((slot) => !slot.playerId)
		if (stillAvailable.length > 0) {
			const slotIds = stillAvailable.map((s) => s.id)
			await this.slotCleanup.releaseSlots(slotIds, event.canChoose)
		}

		if (event.canChoose) {
			this.broadcast.notifyChange(reg.eventId)
		}
	}

	/**
	 * Validate and return admin payment details for the standalone payment flow. A payment that
	 * was started stays available until Stripe has the money.
	 */
	async getAdminPaymentDetails(
		paymentId: number,
		registrationId: number,
		userId: number,
	): Promise<{
		paymentId: number
		registrationId: number
		eventId: number
		eventName: string
		eventDate: string
	}> {
		const payment = await this.findPaymentById(paymentId)
		if (!payment) {
			throw new NotFoundException(`Payment ${paymentId} not found`)
		}

		if (payment.userId !== userId) {
			throw new ForbiddenException("This payment is not associated with your account")
		}

		const started = isPaymentIntentId(payment.paymentCode)
		if (!started && payment.paymentCode.toLowerCase() !== "requested") {
			throw new BadRequestException("This payment has already been processed or is not available")
		}

		if (payment.confirmed) {
			throw new BadRequestException("This payment has already been confirmed")
		}

		const reg = await this.registrationRepository.findRegistrationById(registrationId)
		if (!reg) {
			throw new NotFoundException(`Registration ${registrationId} not found`)
		}

		if (reg.expires && new Date(reg.expires) <= new Date()) {
			throw new BadRequestException(
				"This registration has expired. Please contact an administrator.",
			)
		}

		if (started) await this.unfinishedStatus(payment.paymentCode)

		const event = await this.events.getEventById(reg.eventId)

		return {
			paymentId,
			registrationId,
			eventId: event.id,
			eventName: event.name,
			eventDate: event.startDate,
		}
	}

	/** Find payment by Stripe payment code. */
	async findPaymentByPaymentCode(paymentCode: string): Promise<Payment | null> {
		const row = await this.paymentRepository.findByPaymentCode(paymentCode)
		return row ? toPayment(row) : null
	}

	private calculatePaymentTotal(details: PaymentDetailRequest[]): AmountDue {
		const amounts = details.map((d) => d.amount)
		return calculateAmountDue(amounts)
	}
}
