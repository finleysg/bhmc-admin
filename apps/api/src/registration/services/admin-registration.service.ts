import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from "@nestjs/common"
import { dummyHole } from "@repo/domain/functions"
import {
	type AddPlayersPayment,
	RegistrationStatusValue,
	CompleteRegistration,
	CompletePayment,
	CompleteRegistrationAndPayment,
} from "@repo/domain/types"

import { AuthUserService } from "../../auth"
import { CoursesService } from "../../courses"
import { EventsService } from "../../events"
import { MailService } from "../../mail/mail.service"
import { toCompleteRegistration, toPayment, toPlayer } from "../mappers"
import { PaymentsRepository } from "../repositories/payments.repository"
import { RegistrationRepository } from "../repositories/registration.repository"

/**
 * An admin registration's notification email, membership updates, and its registration and payment
 * for the payment page. Admins add players through EventPlayerService.add.
 */
@Injectable()
export class AdminRegistrationService {
	private readonly logger = new Logger(AdminRegistrationService.name)

	constructor(
		@Inject(RegistrationRepository) private repository: RegistrationRepository,
		@Inject(PaymentsRepository) private paymentsRepository: PaymentsRepository,
		@Inject(AuthUserService) private readonly auth: AuthUserService,
		@Inject(CoursesService) private readonly courses: CoursesService,
		@Inject(EventsService) private readonly events: EventsService,
		@Inject(MailService) private readonly mailService: MailService,
	) {}

	/** Emails the players an admin added, with a payment link when payment is requested. */
	async sendAdminRegistrationNotification(
		eventId: number,
		registrationId: number,
		paymentId: number,
		payment: AddPlayersPayment,
		returningPlayerIds: number[],
	): Promise<void> {
		const event = await this.events.getCompleteClubEventById(eventId, false)
		const registrationRecord = await this.repository.findRegistrationFullById(registrationId)
		const course = registrationRecord.courseId
			? await this.courses.findCourseWithHolesById(registrationRecord.courseId)
			: undefined
		const user = await this.auth.findById(registrationRecord.userId!)

		if (!user) {
			throw new BadRequestException("Inconceivable! No user found for the notification.")
		}

		const eventFeeMap = new Map(event.eventFees.map((ef) => [ef.id, ef]))
		const holeMap = new Map(course?.holes.map((h) => [h.id, h]) ?? [])

		const registrationComplete: CompleteRegistration = {
			id: registrationRecord.id,
			eventId: registrationRecord.eventId,
			notes: registrationRecord.notes ?? undefined,
			courseId: registrationRecord.courseId ?? undefined,
			course: course
				? { ...course, tees: [] }
				: { id: -1, name: "dummy", numberOfHoles: 0, holes: [], tees: [] },
			signedUpBy: registrationRecord.signedUpBy ?? "",
			userId: registrationRecord.userId ?? 0,
			expires: registrationRecord.expires ?? undefined,
			ggId: registrationRecord.ggId ?? undefined,
			createdDate: registrationRecord.createdDate,
			slots: registrationRecord.slots.map((slot) => ({
				id: slot.id,
				registrationId: slot.registrationId ?? 0,
				eventId: slot.eventId,
				startingOrder: slot.startingOrder,
				slot: slot.slot,
				status: slot.status as RegistrationStatusValue,
				holeId: slot.holeId ?? undefined,
				hole: holeMap.get(slot.holeId!) ?? dummyHole(),
				playerId: slot.playerId ?? undefined,
				player: toPlayer(slot.player!),
				ggId: slot.ggId ?? undefined,
				fees: (slot.fees ?? []).map((fee) => ({
					id: fee.id,
					registrationSlotId: fee.registrationSlotId ?? 0,
					paymentId: fee.paymentId,
					amount: parseFloat(fee.amount),
					isPaid: Boolean(fee.isPaid),
					eventFeeId: fee.eventFeeId,
					eventFee: eventFeeMap.get(fee.eventFeeId)!,
				})),
			})),
		}

		await this.mailService.sendAdminRegistrationNotification(
			event,
			registrationComplete,
			paymentId,
			user.email,
			payment,
			returningPlayerIds,
		)
	}

	/** Mark players as members for season. */
	async updateMembershipStatus(playerIds: number[], season: number): Promise<void> {
		for (const playerId of playerIds) {
			await this.repository.updatePlayer(playerId, { isMember: 1, lastSeason: season })
		}
	}

	/**
	 * Retrieve a fully validated CompleteRegistrationAndPayment.
	 * Throws NotFoundException if registration or payment not found.
	 */
	async getCompleteRegistrationAndPayment(
		registrationId: number,
		paymentId: number,
	): Promise<CompleteRegistrationAndPayment> {
		const regRow = await this.repository.findCompleteRegistrationById(registrationId)

		if (!regRow) {
			throw new NotFoundException(`Registration ${registrationId} not found`)
		}

		const completeRegistration = toCompleteRegistration(regRow)

		const paymentRow = await this.paymentsRepository.findPaymentById(paymentId)

		if (!paymentRow) {
			throw new NotFoundException(`Payment ${paymentId} not found`)
		}

		const paymentFees = completeRegistration.slots
			.flatMap((slot) => slot.fees)
			.filter((fee) => fee.paymentId === paymentId)
		const completePayment: CompletePayment = {
			...toPayment(paymentRow),
			details: paymentFees,
		}

		return {
			registration: completeRegistration,
			payment: completePayment,
		}
	}
}
