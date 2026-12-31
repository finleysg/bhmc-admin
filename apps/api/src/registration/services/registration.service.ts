import {
	BadRequestException,
	ForbiddenException,
	Inject,
	Injectable,
	Logger,
	NotFoundException,
} from "@nestjs/common"

import { isValidBirthDate, meetsSeasonAge } from "@repo/domain/functions"
import {
	ClubEvent,
	AuthUser,
	EventTypeChoices,
	RegistrationSlot,
	RegistrationStatusChoices,
	RegistrationTypeChoices,
	RegistrationWithSlots,
	ReserveRequest,
} from "@repo/domain/types"

import {
	eventSession,
	player,
	registration,
	registrationSlot,
	toDbString,
	DrizzleService,
} from "../../database"
import { and, eq, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm"
import { EventsService } from "../../events"
import { SettingsService } from "../../settings"

import {
	AlreadyRegisteredError,
	BirthDateRequiredError,
	CourseRequiredError,
	EventFullError,
	EventRegistrationNotOpenError,
	EventRegistrationWaveError,
	MembersOnlyError,
	MinimumAgeError,
	PaymentInFlightError,
	PlayerConflictError,
	ReturningMembersOnlyError,
	SessionFullError,
	SlotConflictError,
	SlotOverflowError,
} from "../errors/registration.errors"
import { isDuplicateEntryError } from "../../database/database-exception.filter"
import { toRegistrationSlot, toRegistrationWithSlots } from "../mappers"
import { RegistrationRepository } from "../repositories/registration.repository"
import { getCurrentWave, getRegistrationWindow, getStartingWave } from "../wave-calculator"
import { PaymentsService } from "./payments.service"
import { RegistrationBroadcastService } from "./registration-broadcast.service"
import { CleanupService } from "./cleanup.service"

// Expiry times in minutes
const CHOOSABLE_EXPIRY_MINUTES = 5
const NON_CHOOSABLE_EXPIRY_MINUTES = 15

/** When a hold on spots that starts now runs out. */
function holdExpiry(canChoose: boolean): Date {
	const minutes = canChoose ? CHOOSABLE_EXPIRY_MINUTES : NON_CHOOSABLE_EXPIRY_MINUTES
	return new Date(Date.now() + minutes * 60 * 1000)
}

@Injectable()
export class RegistrationService {
	private readonly logger = new Logger(RegistrationService.name)

	constructor(
		@Inject(RegistrationRepository) private readonly repository: RegistrationRepository,
		@Inject(PaymentsService) private readonly payments: PaymentsService,
		@Inject(EventsService) private readonly events: EventsService,
		@Inject(DrizzleService) private readonly drizzle: DrizzleService,
		@Inject(RegistrationBroadcastService) private readonly broadcast: RegistrationBroadcastService,
		@Inject(CleanupService) private readonly slotCleanup: CleanupService,
		@Inject(SettingsService) private readonly settings: SettingsService,
	) {}

	/**
	 * Create and reserve slots for a registration.
	 * For choosable events, reserves the specified slots.
	 * For non-choosable events, creates new slots on demand.
	 */
	async createAndReserve(user: AuthUser, request: ReserveRequest): Promise<RegistrationWithSlots> {
		const signedUpBy = `${user.firstName} ${user.lastName}`
		const event = await this.events.getCompleteClubEventById(request.eventId, false)

		// Check membership restrictions
		if (
			event.registrationType === RegistrationTypeChoices.MEMBER ||
			event.registrationType === RegistrationTypeChoices.RETURNING_MEMBER
		) {
			const playerRow = await this.repository.findPlayerByUserId(user.id)
			if (event.registrationType === RegistrationTypeChoices.MEMBER) {
				if (!playerRow || !playerRow.isMember) {
					throw new MembersOnlyError()
				}
			}
			if (event.registrationType === RegistrationTypeChoices.RETURNING_MEMBER) {
				if (!playerRow || playerRow.lastSeason !== event.season - 1) {
					throw new ReturningMembersOnlyError()
				}
			}
		}

		// Validate request
		await this.validateRegistrationRequest(event, request.slotIds, request.courseId ?? null)

		if (
			event.eventType === EventTypeChoices.SEASON_REGISTRATION &&
			(await this.settings.get("require_birth_date"))
		) {
			if (!user.birthDate || !isValidBirthDate(user.birthDate, new Date())) {
				throw new BirthDateRequiredError()
			}
			const minimumAge = await this.settings.get("minimum_season_age")
			if (!meetsSeasonAge(user.birthDate, minimumAge, event.season)) {
				throw new MinimumAgeError(minimumAge, event.season)
			}
		}

		const expires = holdExpiry(event.canChoose)

		let registrationId: number
		if (event.canChoose) {
			registrationId = await this.reserveChoosableSlots(
				user.id,
				user.playerId,
				event,
				request.courseId!,
				request.slotIds,
				signedUpBy,
				expires,
			)
			this.broadcast.notifyChange(event.id)
		} else {
			registrationId = await this.createNonChoosableSlots(
				user.id,
				user.playerId,
				event,
				signedUpBy,
				expires,
				request.sessionId ?? null,
			)
		}

		return await this.findRegistrationById(registrationId)
	}

	/**
	 * Get a registration by ID, validating that the user owns it or is in the group.
	 */
	async findRegistrationById(
		registrationId: number,
		playerId?: number,
	): Promise<RegistrationWithSlots> {
		const row = await this.repository.findRegistrationFullById(registrationId)

		// Verify group membership: user's player must be in one of the slots
		if (playerId) {
			const isGroupMember = row.slots.some((s) => s.playerId === playerId)
			if (!isGroupMember) {
				throw new ForbiddenException("Not a member of this group")
			}
		}

		return toRegistrationWithSlots(row)
	}

	/** The registration a player is in for an event, or null. */
	async findPlayerRegistration(
		eventId: number,
		playerId: number,
	): Promise<RegistrationWithSlots | null> {
		const id = await this.repository.findRegistrationIdByEventAndPlayer(eventId, playerId)
		return id === null ? null : this.findRegistrationById(id)
	}

	/**
	 * Find a registration slot by ID.
	 */
	async findSlotById(slotId: number): Promise<RegistrationSlot> {
		const row = await this.repository.findRegistrationSlotById(slotId)
		return toRegistrationSlot(row)
	}

	/**
	 * Get a registration by gg id. No validation - not a user facing query.
	 */
	async findRegistrationSlotByGgId(ggId: string): Promise<RegistrationSlot | undefined> {
		const row = await this.repository.findRegistrationSlotByGgId(ggId)

		return row ? toRegistrationSlot(row) : undefined
	}

	/**
	 * Update a slot's player assignment.
	 */
	async updateSlotPlayer(slotId: number, playerId: number | null): Promise<RegistrationSlot> {
		try {
			const row = await this.repository.updateRegistrationSlot(slotId, { playerId })
			return toRegistrationSlot(row)
		} catch (error) {
			if (isDuplicateEntryError(error)) {
				throw new PlayerConflictError()
			}
			throw error
		}
	}

	/**
	 * Update registration notes. Only a member of the group can update.
	 */
	async updateNotes(registrationId: number, playerId: number, notes: string | null): Promise<void> {
		const reg = await this.findRegistrationById(registrationId, playerId)
		if (!reg) {
			throw new NotFoundException(`No registration found with id ${registrationId}`)
		}
		await this.repository.updateRegistration(registrationId, { notes })
	}

	/**
	 * Add players to a registration group, held for as long as a new sign-up until they are paid
	 * for. The hold is the group's: one already running is only ever extended.
	 * Any group member can add players.
	 */
	async addPlayersToRegistration(
		registrationId: number,
		playerIds: number[],
		playerId: number,
	): Promise<RegistrationWithSlots> {
		const regWithSlots = await this.findRegistrationById(registrationId, playerId)
		const event = await this.events.getEventById(regWithSlots.eventId)

		// Atomic duplicate check + slot assignment with row locks
		await this.drizzle.db.transaction(async (tx) => {
			// Look up player details for validation and error messages
			const players = await tx
				.select({
					id: player.id,
					firstName: player.firstName,
					lastName: player.lastName,
					isMember: player.isMember,
					lastSeason: player.lastSeason,
				})
				.from(player)
				.where(inArray(player.id, playerIds))
			const playerNameMap = new Map(players.map((p) => [p.id, `${p.firstName} ${p.lastName}`]))

			// Validate membership restrictions
			if (event.registrationType === RegistrationTypeChoices.MEMBER) {
				for (const p of players) {
					if (!p.isMember) {
						throw new MembersOnlyError(playerNameMap.get(p.id))
					}
				}
			}
			if (event.registrationType === RegistrationTypeChoices.RETURNING_MEMBER) {
				for (const p of players) {
					if (p.lastSeason !== event.season - 1) {
						throw new ReturningMembersOnlyError(playerNameMap.get(p.id))
					}
				}
			}

			// Check no players are already registered for this event (with row lock)
			for (const pid of playerIds) {
				const existingReg = await this.repository.findRegistrationIdByEventAndPlayer(
					regWithSlots.eventId,
					pid,
					tx,
				)
				if (existingReg) {
					throw new AlreadyRegisteredError(playerNameMap.get(pid) ?? `Player ${pid}`)
				}
			}

			// Inherit session from existing slots
			const existingSessionId = regWithSlots.slots.find((s) => s.sessionId)?.sessionId ?? null

			if (event.canChoose) {
				// For canChoose events, find available slots on the same hole/starting_order
				const existingSlot = regWithSlots.slots[0]
				const availableSlots = await tx
					.select()
					.from(registrationSlot)
					.where(
						and(
							eq(registrationSlot.eventId, regWithSlots.eventId),
							eq(registrationSlot.holeId, existingSlot.holeId!),
							eq(registrationSlot.startingOrder, existingSlot.startingOrder),
							eq(registrationSlot.status, RegistrationStatusChoices.AVAILABLE),
						),
					)
					.orderBy(registrationSlot.slot)
					.for("update")

				if (playerIds.length > availableSlots.length) {
					throw new SlotOverflowError(registrationId, playerIds.length)
				}

				// Claim available slots: assign to this registration with player and PENDING status
				for (let i = 0; i < playerIds.length; i++) {
					await tx
						.update(registrationSlot)
						.set({
							playerId: playerIds[i],
							registrationId,
							status: RegistrationStatusChoices.PENDING,
							sessionId: existingSessionId,
						})
						.where(eq(registrationSlot.id, availableSlots[i].id))
				}
			} else {
				// For non-canChoose events, fill existing empty slots first, then create new ones
				const existingSlots = regWithSlots.slots
				const emptySlots = existingSlots
					.filter((s) => s.playerId === undefined)
					.sort((a, b) => a.slot - b.slot)

				// Capacity check: total occupied + new players must not exceed group size
				const occupiedCount = existingSlots.filter((s) => s.playerId !== undefined).length
				const maxGroupSize = event.maximumSignupGroupSize ?? event.groupSize ?? 0
				if (occupiedCount + playerIds.length > maxGroupSize) {
					throw new SlotOverflowError(registrationId, playerIds.length)
				}

				// Fill existing empty slots first
				let i = 0
				for (; i < Math.min(playerIds.length, emptySlots.length); i++) {
					await this.repository.updateRegistrationSlot(
						emptySlots[i].id,
						{
							playerId: playerIds[i],
							sessionId: existingSessionId,
							status: RegistrationStatusChoices.PENDING,
						},
						tx,
					)
				}

				// Create new slots for remaining players (slots were deleted by a prior drop)
				if (i < playerIds.length) {
					const maxSlot = existingSlots.reduce((max, s) => Math.max(max, s.slot), -1)
					for (let j = i; j < playerIds.length; j++) {
						await tx.insert(registrationSlot).values({
							eventId: regWithSlots.eventId,
							playerId: playerIds[j],
							registrationId,
							status: RegistrationStatusChoices.PENDING,
							sessionId: existingSessionId,
							startingOrder: maxSlot + 1 + (j - i),
							slot: maxSlot + 1 + (j - i),
						})
					}
				}
			}

			const expires = toDbString(holdExpiry(event.canChoose))
			await tx
				.update(registration)
				.set({ expires })
				.where(
					and(
						eq(registration.id, registrationId),
						or(isNull(registration.expires), lt(registration.expires, sql`${expires}`)),
					),
				)
		})

		this.broadcast.notifyChange(regWithSlots.eventId)
		return await this.findRegistrationById(registrationId)
	}

	/**
	 * Release players added to a group who aren't paid for, when the member adding them cancels.
	 * Ones already released are skipped. Refuses, like cancelRegistration, once paying has started.
	 * Returns the ids of the players released.
	 */
	async releaseAddedPlayers(
		registrationId: number,
		playerIds: number[],
		playerId: number,
	): Promise<number[]> {
		const reg = await this.findRegistrationById(registrationId, playerId)
		const slots = reg.slots.filter(
			(s) =>
				!!s.playerId &&
				s.playerId !== playerId &&
				playerIds.includes(s.playerId) &&
				s.status !== RegistrationStatusChoices.RESERVED,
		)
		if (slots.length === 0) return []

		const slotIds = slots.map((s) => s.id)
		const payments = await this.payments.findPaymentsForSlots(slotIds)
		const blocking = payments.find((p) => p.confirmed || p.paymentCode !== "pending")
		if (blocking) throw new PaymentInFlightError(registrationId, blocking.id)

		for (const p of payments) {
			await this.payments.deletePaymentAndFees(p.id)
		}
		const canChoose = await this.events.isCanChooseHolesEvent(reg.eventId)
		await this.slotCleanup.releaseSlots(slotIds, canChoose)

		const stillHeld = reg.slots.some(
			(s) => s.status === RegistrationStatusChoices.PENDING && !slotIds.includes(s.id),
		)
		if (!stillHeld) await this.repository.updateRegistration(registrationId, { expires: null })

		this.broadcast.notifyChange(reg.eventId)
		return slots.map((s) => s.playerId!)
	}

	/**
	 * Cancel a registration and release slots.
	 *
	 * Refuses to cancel when any payment for this registration has been captured
	 * or has a Stripe PaymentIntent attached (paymentCode != "pending"). Releasing
	 * slots in that window orphans the captured payment and lets the user re-register
	 * for the same slots — the duplicate-payment bug fixed here.
	 */
	async cancelRegistration(registrationId: number, playerId: number): Promise<void> {
		const reg = await this.findRegistrationById(registrationId, playerId)
		if (!reg) {
			this.logger.warn(`Registration ${registrationId} not found for cancel`)
			return
		}

		// Server-side enumeration: do NOT trust a client-supplied paymentId hint —
		// the React state can be reset (provider remount after navigating back from
		// /complete), and we'd silently skip the payment delete and orphan the row.
		const payments = await this.payments.findPaymentsForRegistration(registrationId)
		const blocking = payments.find((p) => p.confirmed || p.paymentCode !== "pending")
		if (blocking) {
			this.logger.warn(
				`Refusing cancel of registration ${registrationId}: payment ${blocking.id} ` +
					`has confirmed=${blocking.confirmed}, paymentCode=${blocking.paymentCode}`,
			)
			throw new PaymentInFlightError(registrationId, blocking.id)
		}

		for (const p of payments) {
			await this.payments.deletePaymentAndFees(p.id)
		}

		const canChoose = await this.events.isCanChooseHolesEvent(reg.eventId)
		await this.slotCleanup.releaseSlotsByRegistration(registrationId, canChoose)
		// Null out userId/expires instead of hard-deleting. The changelog table has
		// a NOT NULL FK to registration.id, so deletes fail (errno 1451) once any
		// audit row has been written for this registration.
		await this.repository.updateRegistration(registrationId, { userId: null, expires: null })

		if (canChoose) {
			this.broadcast.notifyChange(reg.eventId)
		}
	}

	// =============================================================================
	// Internal helpers
	// =============================================================================

	private async validateRegistrationRequest(
		event: ClubEvent,
		slotIds: number[],
		courseId: number | null,
	): Promise<void> {
		// Ensure we have at least one slot
		if (event.canChoose && slotIds.length === 0) {
			throw new BadRequestException("At least one slot must be requested")
		}

		// Check registration window
		const window = getRegistrationWindow(event)
		if (window === "n/a" || window === "future" || window === "past") {
			throw new EventRegistrationNotOpenError()
		}

		// Validate wave restrictions during priority window
		if (window === "priority" && event.signupWaves) {
			const slot = await this.repository.findRegistrationSlotWithHoleById(slotIds[0])
			const currentWave = getCurrentWave(event)
			const slotWave = getStartingWave(event, slot.startingOrder, slot.hole.holeNumber)
			if (slotWave > currentWave) {
				throw new EventRegistrationWaveError(slotWave)
			}
		}

		// Check course requirement for choosable events
		if (event.canChoose && !courseId) {
			throw new CourseRequiredError()
		}
	}

	private async reserveChoosableSlots(
		userId: number,
		playerId: number,
		event: ClubEvent,
		courseId: number,
		slotIds: number[],
		signedUpBy: string,
		expires: Date,
	): Promise<number> {
		let registrationId = 0

		const existing = await this.repository.findRegistrationByUserAndEvent(userId, event.id)
		if (existing) {
			// Check if already has reserved or in-progress slots
			const reservedSlots = existing.slots.filter(
				(s) =>
					s.status === RegistrationStatusChoices.AWAITING_PAYMENT ||
					s.status === RegistrationStatusChoices.RESERVED,
			)
			if (reservedSlots.length > 0) {
				throw new AlreadyRegisteredError(signedUpBy)
			}

			// Only PENDING slots remain — clean up the stale registration
			this.logger.log(`Cleaning up stale choosable registration ${existing.id} for user ${userId}`)
			await this.cleanupStaleRegistration(existing.id, true)
		}

		// Optimistic concurrency control to reserve slots
		await this.drizzle.db.transaction(async (tx) => {
			const slots = await tx
				.select()
				.from(registrationSlot)
				.where(inArray(registrationSlot.id, slotIds))
				.for("update") // Row-level lock

			// Defensive: if any requested slot is missing (deleted by an event sync,
			// for example) we must not silently create a registration with fewer slots
			// than the user asked for. Treat it as a conflict so the caller retries.
			if (slots.length !== slotIds.length) {
				throw new SlotConflictError()
			}

			// Validate all slots are AVAILABLE
			for (const slot of slots) {
				if (slot.status !== RegistrationStatusChoices.AVAILABLE) {
					throw new SlotConflictError()
				}
			}

			// Always create a fresh registration
			const [result] = await tx.insert(registration).values({
				eventId: event.id,
				userId,
				courseId,
				signedUpBy,
				expires: toDbString(expires),
				createdDate: toDbString(new Date()),
			})
			registrationId = Number(result.insertId)

			// Assign requesting player to lowest numbered slot
			const lowestSlotId = Math.min(...slots.map((s) => s.id))
			for (const slot of slots) {
				const pid = slot.id === lowestSlotId ? playerId : null
				await tx
					.update(registrationSlot)
					.set({ playerId: pid, status: RegistrationStatusChoices.PENDING, registrationId })
					.where(eq(registrationSlot.id, slot.id))
			}
		})

		// Should not be possible, but check registrationId was set
		if (registrationId === 0) {
			throw new Error("Failed to create or update registration")
		}

		return registrationId
	}

	private async createNonChoosableSlots(
		userId: number,
		playerId: number,
		event: ClubEvent,
		signedUpBy: string,
		expires: Date,
		sessionId: number | null = null,
	): Promise<number> {
		const slotCount = event.maximumSignupGroupSize ?? 1

		// Clean up any stale (non-reserved) registration BEFORE the main transaction.
		// This keeps the transaction short and avoids holding row locks during cleanup.
		const existing = await this.repository.findRegistrationByUserAndEvent(userId, event.id)
		if (existing) {
			const hasReservedSlots = existing.slots.some(
				(s) => s.status === RegistrationStatusChoices.RESERVED,
			)
			if (hasReservedSlots) {
				throw new AlreadyRegisteredError(signedUpBy)
			}
			this.logger.log(
				`Cleaning up stale non-choosable registration ${existing.id} for user ${userId}`,
			)
			await this.cleanupStaleRegistration(existing.id, false)
		}

		// Minimal transaction: capacity check + create registration + create slots.
		// Uses COUNT instead of FOR UPDATE to avoid row-level locking that caused
		// lock wait timeouts during concurrent registration.
		return await this.drizzle.db.transaction(async (tx) => {
			const statusFilter = inArray(registrationSlot.status, [
				RegistrationStatusChoices.PENDING,
				RegistrationStatusChoices.AWAITING_PAYMENT,
				RegistrationStatusChoices.RESERVED,
			])

			if (sessionId) {
				const [countResult] = await tx
					.select({ count: sql<number>`COUNT(*)` })
					.from(registrationSlot)
					.where(
						and(
							eq(registrationSlot.eventId, event.id),
							eq(registrationSlot.sessionId, sessionId),
							isNotNull(registrationSlot.playerId),
							statusFilter,
						),
					)

				const [session] = await tx
					.select()
					.from(eventSession)
					.where(eq(eventSession.id, sessionId))
					.limit(1)

				if (!session) {
					throw new BadRequestException(`Session ${sessionId} not found`)
				}

				if (Number(countResult.count) + 1 > session.registrationLimit) {
					throw new SessionFullError(session.name)
				}
			} else {
				const [countResult] = await tx
					.select({ count: sql<number>`COUNT(*)` })
					.from(registrationSlot)
					.where(
						and(
							eq(registrationSlot.eventId, event.id),
							isNotNull(registrationSlot.playerId),
							statusFilter,
						),
					)

				if (event.registrationMaximum) {
					if (Number(countResult.count) + 1 > event.registrationMaximum) {
						throw new EventFullError()
					}
				}
			}

			// Safety check: handle race where a registration appeared after pre-tx cleanup
			const [existingInTx] = await tx
				.select()
				.from(registration)
				.where(and(eq(registration.userId, userId), eq(registration.eventId, event.id)))

			if (existingInTx) {
				const reservedSlots = await tx
					.select()
					.from(registrationSlot)
					.where(
						and(
							eq(registrationSlot.registrationId, existingInTx.id),
							eq(registrationSlot.status, RegistrationStatusChoices.RESERVED),
						),
					)
				if (reservedSlots.length > 0) {
					throw new AlreadyRegisteredError(signedUpBy)
				}
				this.logger.log(
					`Cleaning up stale non-choosable registration ${existingInTx.id} for user ${userId} (in-tx fallback)`,
				)
				await this.cleanupStaleRegistration(existingInTx.id, false)
			}

			const [result] = await tx.insert(registration).values({
				eventId: event.id,
				userId,
				signedUpBy,
				expires: toDbString(expires),
				createdDate: toDbString(new Date()),
			})
			const registrationId = Number(result.insertId)

			// Create new slots
			const slotIds: number[] = []
			for (let i = 0; i < slotCount; i++) {
				const pid = i === 0 ? playerId : null
				const [result] = await tx.insert(registrationSlot).values({
					eventId: event.id,
					playerId: pid,
					sessionId,
					registrationId,
					status: RegistrationStatusChoices.PENDING,
					startingOrder: i,
					slot: i,
				})
				slotIds.push(Number(result.insertId))
			}

			return registrationId
		})
	}

	private async cleanupStaleRegistration(
		registrationId: number,
		canChoose: boolean,
	): Promise<void> {
		// Resolve eventId before mutating so we can broadcast after the rows are gone.
		const reg = await this.repository.findRegistrationFullById(registrationId).catch(() => null)

		// Same guard as cancelRegistration. deletePaymentsForRegistration would skip
		// a confirmed/in-flight payment but we'd still release the slots and null
		// userId — handing the user a fresh duplicate-able registration. Refuse
		// outright so the caller surfaces the problem instead of masking it.
		const payments = await this.payments.findPaymentsForRegistration(registrationId)
		const blocking = payments.find((p) => p.confirmed || p.paymentCode !== "pending")
		if (blocking) {
			this.logger.warn(
				`Refusing stale cleanup of registration ${registrationId}: payment ${blocking.id} ` +
					`has confirmed=${blocking.confirmed}, paymentCode=${blocking.paymentCode}`,
			)
			throw new PaymentInFlightError(registrationId, blocking.id)
		}

		await this.payments.deletePaymentsForRegistration(registrationId)
		await this.slotCleanup.releaseSlotsByRegistration(registrationId, canChoose)
		// Null out userId/expires instead of deleting the registration row. The
		// changelog table has a NOT NULL FK to registration.id, so a hard delete
		// fails with errno 1451 once any changelog entry has been written for
		// this registration (e.g. an `add_players` audit row from a teammate
		// invite). Nulling userId makes findRegistrationByUserAndEvent skip the
		// row, so the user can sign up again, while preserving the audit trail.
		// This mirrors the behavior of CleanupService.cleanUpExpired.
		await this.repository.updateRegistration(registrationId, { userId: null, expires: null })

		// For can-choose events, releasing slots is a visible state change for every
		// other client browsing the tee sheet. Broadcast so they see slots come back
		// to AVAILABLE — even if a subsequent reserve attempt for this user fails.
		if (canChoose && reg?.eventId) {
			this.broadcast.notifyChange(reg.eventId)
		}
	}
}
