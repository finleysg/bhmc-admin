import {
	BadGatewayException,
	BadRequestException,
	ConflictException,
	ForbiddenException,
	HttpException,
	Inject,
	Injectable,
	Logger,
	NotFoundException,
} from "@nestjs/common"
import {
	calculateAmountDue,
	getAmount,
	getStart,
	isTeamFee,
	type SlotStart,
} from "@repo/domain/functions"
import {
	EventTypeChoices,
	NotificationTypeChoices,
	RegistrationStatusChoices,
	type AddPlayersInput,
	type AddPlayersPayment,
	type AddPlayersPlan,
	type AddPlayersResult,
	type AmountDue,
	type AvailableSlotGroup,
	type ClubEvent,
	type CompleteClubEvent,
	type DropPlayersInput,
	type DropPlayersPlan,
	type DropPlayersResult,
	type EventGroup,
	type EventPlayerRow,
	type Hole,
	type MovePlayersInput,
	type MovePlayersPlan,
	type MovePlayersResult,
	type Page,
	type RegistrationSlot,
	type RegistrationStatusValue,
	type ReplacePlayerInput,
	type ReplacePlayerPlan,
	type ReplacePlayerResult,
	type SwapPlayersInput,
	type SwapPlayersPlan,
	type SwapPlayersResult,
} from "@repo/domain/types"

import type { MySql2Database } from "drizzle-orm/mysql2"

import { AuditService, type AuditContext } from "../../audit"
import { toPage, type Paging } from "../../common"
import { CoursesService } from "../../courses"
import { toHole } from "../../courses/mappers"
import {
	DrizzleService,
	toDbString,
	type PaymentRow,
	type PlayerRow,
	type RegistrationSlotRow,
} from "../../database"
import { EventsService } from "../../events"
import { StripeService } from "../../stripe/stripe.service"
import { CheckInRepository } from "../check-in/check-in.repository"
import { teamsOf } from "../check-in/teams"
import { closePaymentIntent } from "../close-payment-intent"
import { EventRegistrationWaveError } from "../errors/registration.errors"
import { InspectorRepository } from "../inspector/inspector.repository"
import { isPaymentIntentId } from "../inspector/stripe-check"
import { toPlayer, toRegistrationSlot } from "../mappers"
import { RegistrationRepository } from "../repositories/registration.repository"
import { ChangeLogService } from "../services/changelog.service"
import { RefundService, type IssuedRefund } from "../services/refund.service"
import { getCurrentWave, getRegistrationWindow, getStartingWave } from "../wave-calculator"

import { EventPlayerNotifier } from "./event-player.notifier"
import { EventPlayerRepository } from "./event-player.repository"

/**
 * Who is making a change. An admin's change (admin site, CLI, MCP) is recorded in the audit
 * history and the change log; a member's (their own group, from the public site) in the change
 * log only. Permissions are decided by the controllers, not here.
 */
export type EventPlayerActor =
	{ kind: "admin"; audit: AuditContext } | { kind: "member"; userId: number; playerId: number }

const RESERVED = RegistrationStatusChoices.RESERVED
const AVAILABLE = RegistrationStatusChoices.AVAILABLE
/** Statuses of a slot held for payment. */
const HELD: string[] = [
	RegistrationStatusChoices.PENDING,
	RegistrationStatusChoices.AWAITING_PAYMENT,
]
const REQUESTED = "Requested"
/** How long players are held again when a payment they had started is canceled. */
const REOPENED_HOLD_HOURS = 24

const heldPlayers = (slots: RegistrationSlotRow[]) =>
	slots.filter((s) => HELD.includes(s.status) && s.playerId !== null)

/** The code of a payment to be made at the event. Its fees are owed at check-in. */
export const PAY_LATER = "Pay later"
const PAYMENT_CODES = { request: "Requested", later: PAY_LATER, waived: "Waived" } as const

const actorId = (actor: EventPlayerActor) =>
	actor.kind === "admin" ? actor.audit.actorId : actor.userId

const fullName = (p: { firstName: string | null; lastName: string | null }) =>
	`${p.firstName ?? ""} ${p.lastName ?? ""}`.trim()

const dollars = (refunds: IssuedRefund[]) =>
	`$${refunds.reduce((sum, r) => sum + r.amount, 0).toFixed(2)}`

/** The start of a slot, e.g. "8B" or "8:10 AM"; null when players don't choose a start. */
function startOf(event: ClubEvent, slot: SlotStart, holes: Hole[]): string | null {
	try {
		const start = getStart(event, slot, holes)
		return start === "N/A" ? null : start
	} catch {
		return null
	}
}

/** Where a slot starts, as the change log records it. */
interface StartParts {
	course?: string
	start?: string
}

const label = (p: StartParts) => [p.course, p.start].filter(Boolean).join(" ") || "N/A"

/**
 * Event player management: an event's players and groups, and the changes made to them (drop,
 * move, replace, swap, notes). Each change validates and writes against locked rows in one
 * transaction, with its audit and change log entries; Stripe refunds run before it and
 * notifications after.
 */
@Injectable()
export class EventPlayerService {
	private readonly logger = new Logger(EventPlayerService.name)

	constructor(
		@Inject(DrizzleService) private readonly drizzle: DrizzleService,
		@Inject(EventPlayerRepository) private readonly repository: EventPlayerRepository,
		@Inject(RegistrationRepository) private readonly registrations: RegistrationRepository,
		@Inject(EventsService) private readonly events: EventsService,
		@Inject(CoursesService) private readonly courses: CoursesService,
		@Inject(RefundService) private readonly refunds: RefundService,
		@Inject(AuditService) private readonly audit: AuditService,
		@Inject(ChangeLogService) private readonly changeLog: ChangeLogService,
		@Inject(EventPlayerNotifier) private readonly notifier: EventPlayerNotifier,
		@Inject(StripeService) private readonly stripe: StripeService,
		@Inject(InspectorRepository) private readonly inspector: InspectorRepository,
		@Inject(CheckInRepository) private readonly checkIn: CheckInRepository,
	) {}

	// ==================== READS ====================

	/** One page of the event's players, matching a name, email, or GHIN. */
	async list(
		eventId: number,
		q: string | undefined,
		paging: Paging,
	): Promise<Page<EventPlayerRow>> {
		const event = await this.events.getEventById(eventId)
		const { rows, total } = await this.repository.listPlayers(eventId, q, paging)
		const paid = new Map(
			(await this.repository.findPaidTotals(rows.map((r) => r.slot.id))).map((p) => [
				p.slotId,
				Number(p.paid ?? 0),
			]),
		)
		const items = rows.map((r) => ({
			slotId: r.slot.id,
			registrationId: r.slot.registrationId!,
			playerId: r.slot.playerId!,
			playerName: fullName(r),
			ghin: r.ghin,
			courseName: r.courseName,
			start: startOf(event, toSlotStart(r.slot), r.hole ? [toHole(r.hole)] : []),
			signedUpBy: r.signedUpBy,
			paid: paid.get(r.slot.id) ?? 0,
		}))
		return toPage(items, total, paging)
	}

	/** A group of the event: its slots, players, fees, and notes. */
	async group(eventId: number, registrationId: number): Promise<EventGroup> {
		const { registration, courseName } = await this.findGroup(eventId, registrationId)
		const event = await this.events.getEventById(eventId)
		const slotRows = await this.repository.findGroupSlots(registrationId)
		const feeRows = await this.repository.findFeesOfSlots(slotRows.map((s) => s.slot.id))
		const first = slotRows[0]
		return {
			id: registration.id,
			eventId,
			courseId: registration.courseId,
			courseName,
			start: first
				? startOf(event, toSlotStart(first.slot), first.hole ? [toHole(first.hole)] : [])
				: null,
			signedUpBy: registration.signedUpBy,
			createdDate: registration.createdDate,
			notes: registration.notes,
			slots: slotRows.map(({ slot, ...p }) => ({
				id: slot.id,
				status: slot.status as RegistrationStatusValue,
				playerId: slot.playerId,
				playerName: slot.playerId === null ? null : fullName(p),
				fees: feeRows
					.filter((f) => f.fee.registrationSlotId === slot.id)
					.map(({ fee, feeTypeName, paymentCode }) => ({
						id: fee.id,
						feeTypeName,
						amount: Number(fee.amount),
						isPaid: Boolean(fee.isPaid),
						isWaived: !fee.isPaid && paymentCode === PAYMENT_CODES.waived,
						paymentId: fee.paymentId,
						refundable: isRefundable(fee, paymentCode),
					})),
			})),
		}
	}

	/** The group the player is in, for a member managing their own group. */
	async groupIdOf(eventId: number, playerId: number): Promise<number> {
		const registrationId = await this.registrations.findRegistrationIdByEventAndPlayer(
			eventId,
			playerId,
		)
		if (registrationId === null) {
			throw new NotFoundException("You are not registered for this event")
		}
		return registrationId
	}

	/**
	 * The starts on a course with at least `players` open slots. During a priority window with
	 * waves, starts in waves not yet open are left out.
	 */
	async openSpots(
		eventId: number,
		courseId: number,
		players: number,
	): Promise<AvailableSlotGroup[]> {
		const event = await this.events.getEventById(eventId)
		const rows = await this.registrations.findAvailableSlots(eventId, courseId)
		const waves = getRegistrationWindow(event) === "priority" && !!event.signupWaves
		const currentWave = waves ? getCurrentWave(event) : Infinity

		const starts = new Map<string, AvailableSlotGroup>()
		for (const row of rows) {
			const { holeNumber } = row.hole
			if (waves && getStartingWave(event, row.slot.startingOrder, holeNumber) > currentWave)
				continue
			const key = `${row.slot.holeId}-${row.slot.startingOrder}`
			const start = starts.get(key) ?? {
				holeId: row.slot.holeId!,
				holeNumber,
				startingOrder: row.slot.startingOrder,
				slots: [] as RegistrationSlot[],
			}
			start.slots.push({ ...toRegistrationSlot(row.slot), hole: toHole(row.hole) })
			starts.set(key, start)
		}
		return [...starts.values()].filter((s) => s.slots.length >= players)
	}

	// ==================== CHANGES ====================

	/**
	 * Drops players from their group. The given fees (paid through Stripe, on the dropped players)
	 * are refunded first; if a refund fails nothing is dropped. A $0 fee needs no refund and is
	 * left out. The fees are detached; the slots become Available where players choose slots, and
	 * are removed otherwise. Dropping from a season registration takes the players' membership away.
	 *
	 * An admin can also drop a player held for payment: their unpaid fees come off the open payment
	 * (a payment started online is canceled at Stripe first), and anyone left on it can still pay.
	 * When the player asked to pay is dropped, someone left is emailed the request instead.
	 */
	async drop(
		eventId: number,
		registrationId: number,
		input: DropPlayersInput,
		actor: EventPlayerActor,
	): Promise<DropPlayersResult> {
		const { event, groupSlots, players, toRefund, names, heldSlotIds } = await this.prepareDrop(
			eventId,
			registrationId,
			input,
			actor.kind === "admin",
		)
		const closed = heldSlotIds.length
			? await this.closeOpenPayments(heldPlayers(groupSlots.map((s) => s.slot)).map((s) => s.id))
			: new Set<string>()

		const issued = toRefund.size
			? await this.refunds.refundFees([...toRefund.keys()], actorId(actor))
			: []
		const refunded = new Set(issued.flatMap((r) => r.feeIds))
		if ([...toRefund.keys()].some((id) => !refunded.has(id))) {
			throw new ConflictException(
				"A fee changed while it was being refunded, so nobody was dropped." +
					(issued.length ? ` ${dollars(issued)} was refunded. Check the group and try again.` : ""),
			)
		}

		let handedOver = null as { paymentId: number; returning: number[] } | null
		try {
			await this.drizzle.db.transaction(async (tx) => {
				await this.repository.lockRegistrations(tx, [registrationId])
				const locked = await this.repository.lockSlotsOfRegistration(tx, registrationId)
				if (locked.some((s) => heldSlotIds.includes(s.id) && s.status === RESERVED)) {
					throw new ConflictException("The player was just paid for. Reload the group.")
				}
				const dropping = this.assertDroppable(locked, input.slotIds, heldSlotIds)
				this.assertMember(actor, locked)
				const fees = await this.repository.lockFeesOfSlots(tx, input.slotIds)
				if (
					dropping.some((s) => s.playerId !== players.get(s.id)) ||
					[...toRefund].some(
						([id, slotId]) => fees.find((f) => f.id === id)?.registrationSlotId !== slotId,
					)
				) {
					throw new ConflictException("A player in the group changed. Reload the group.")
				}
				const { settled, requests } = await this.withdrawFees(
					tx,
					event,
					input.slotIds,
					locked,
					closed,
				)
				await this.repository.detachFees(
					tx,
					fees.filter((f) => !settled.has(f.id)).map((f) => f.id),
				)
				if (heldSlotIds.length) {
					const stillHeld = heldPlayers(locked).filter((s) => !input.slotIds.includes(s.id))
					if (stillHeld.length === 0) {
						// The hold is over, and slots nobody took are released.
						const empty = locked
							.filter((s) => HELD.includes(s.status) && s.playerId === null)
							.map((s) => s.id)
						if (event.canChoose) await this.repository.freeSlots(tx, empty)
						else await this.repository.deleteSlots(tx, empty)
						await this.checkIn.clearExpiry(tx, registrationId)
					} else if (closed.size) {
						// Starting to pay had ended the hold's time limit.
						const expires = new Date(Date.now() + REOPENED_HOLD_HOURS * 3_600_000)
						await this.repository.setExpiry(tx, registrationId, toDbString(expires))
					}
					// Only the payer can open the payment link, so when they are dropped, the first
					// player left with an account takes the request over.
					const people = await this.repository.findPlayers(
						heldPlayers(locked).map((s) => s.playerId!),
					)
					const userIdOf = (s: RegistrationSlotRow) =>
						people.find((p) => p.id === s.playerId)?.userId ?? null
					const droppedUsers = dropping.map(userIdOf)
					const heir = stillHeld.map(userIdOf).find((id) => id !== null)
					const request = requests.find((p) => droppedUsers.includes(p.userId))
					if (heir && request) {
						await this.repository.changePayer(tx, registrationId, request.id, heir)
						handedOver = {
							paymentId: request.id,
							returning: people.filter((p) => p.lastSeason === event.season - 1).map((p) => p.id),
						}
					}
				}
				if (event.canChoose) {
					await this.repository.freeSlots(tx, input.slotIds)
				} else {
					await this.repository.deleteSlots(tx, input.slotIds)
				}
				const playerIds = dropping.map((s) => s.playerId!)
				if (event.eventType === EventTypeChoices.SEASON_REGISTRATION) {
					// A player held for payment isn't a member through this registration yet.
					await this.repository.clearMembership(
						tx,
						dropping.filter((s) => s.status === RESERVED).map((s) => s.playerId!),
					)
				}
				if (actor.kind === "admin") {
					await this.audit.record(tx, actor.audit, {
						operation: "registration.players.drop",
						entityType: "registration",
						entityId: registrationId,
						eventId,
						before: { playerIds, feeIds: fees.map((f) => f.id), refundedFeeIds: [] },
						after: { playerIds: [], feeIds: [], refundedFeeIds: [...refunded] },
					})
				}
				await this.changeLog.record(tx, {
					eventId,
					registrationId,
					action: "drop",
					actorId: actorId(actor),
					isAdmin: actor.kind === "admin",
					details: { players: names, ...(issued.length ? { refunded: true } : {}) },
				})
			})
		} catch (error) {
			if (issued.length && error instanceof HttpException) {
				throw new ConflictException(
					`${error.message} Nobody was dropped, but ${dollars(issued)} was refunded. Check the group and try again.`,
				)
			}
			throw error
		}

		if (handedOver) {
			const { paymentId, returning } = handedOver
			await this.notifier.added(eventId, registrationId, paymentId, "request", returning)
		} else {
			this.notifier.changed(eventId)
		}
		return {
			droppedCount: input.slotIds.length,
			refunds: issued.map((r) => ({ paymentId: r.paymentId, amount: r.amount })),
		}
	}

	/**
	 * Moves players of a group to the open slots of another start (for events where players choose
	 * a start). Their fees go with them. Moving to another course puts them in a new group there.
	 */
	async move(
		eventId: number,
		registrationId: number,
		input: MovePlayersInput,
		actor: EventPlayerActor,
	): Promise<MovePlayersResult> {
		const { event, destination, groupSlots, sources, candidateIds, from, to, crossCourse } =
			await this.prepareMove(eventId, registrationId, input)

		const destinationId = await this.drizzle.db.transaction(async (tx) => {
			const [group] = await this.repository.lockRegistrations(tx, [registrationId])
			const locked = await this.repository.lockSlots(tx, [...input.slotIds, ...candidateIds])
			const moving = this.assertDroppable(
				locked.filter((s) => s.registrationId === registrationId),
				input.slotIds,
			)
			this.assertMember(actor, moving)
			if (moving.some((s, i) => s.playerId !== sources[i].playerId)) {
				throw new ConflictException("A player in the group changed. Reload the group.")
			}
			const open = locked
				.filter((s) => candidateIds.includes(s.id) && s.status === AVAILABLE)
				.sort((a, b) => a.slot - b.slot || a.id - b.id)
			if (open.length < moving.length) {
				throw new ConflictException(
					`That start no longer has room for ${moving.length}. Choose another start.`,
				)
			}

			const destinationId = crossCourse
				? await this.repository.insertRegistration(tx, {
						eventId,
						courseId: destination.courseId,
						signedUpBy: group.signedUpBy,
						userId: group.userId,
						createdDate: toDbString(new Date()),
					})
				: registrationId
			const fees = await this.repository.lockFeesOfSlots(tx, input.slotIds)
			// Free the sources first: a player can hold only one slot of an event.
			await this.repository.freeSlots(tx, input.slotIds)
			for (const [i, source] of moving.entries()) {
				const target = open[i]
				if (!(await this.repository.claimSlot(tx, target.id, source.playerId!, destinationId))) {
					throw new ConflictException("That start was just taken. Choose another start.")
				}
				await this.repository.setFeesSlot(
					tx,
					fees.filter((f) => f.registrationSlotId === source.id).map((f) => f.id),
					target.id,
				)
			}

			if (actor.kind === "admin") {
				await this.audit.record(tx, actor.audit, {
					operation: "registration.players.move",
					entityType: "registration",
					entityId: registrationId,
					eventId,
					before: { start: label(from), slotIds: moving.map((s) => s.id), registrationId },
					after: {
						start: label(to),
						slotIds: open.slice(0, moving.length).map((s) => s.id),
						registrationId: destinationId,
					},
				})
			}
			await this.changeLog.record(tx, {
				eventId,
				registrationId,
				action: "move",
				actorId: actorId(actor),
				isAdmin: actor.kind === "admin",
				details: { fromCourse: from.course, from: from.start, toCourse: to.course, to: to.start },
			})
			return destinationId
		})

		const players = groupSlots
			.filter((s) => input.slotIds.includes(s.slot.id))
			.map((s) => ({ firstName: s.firstName ?? "", email: s.email ?? "" }))
		await this.notifier.moved(event, players, label(from), label(to))
		return { movedCount: input.slotIds.length, registrationId: destinationId }
	}

	/** Puts another player, not registered for the event, in a slot of the group. */
	async replace(
		eventId: number,
		registrationId: number,
		input: ReplacePlayerInput,
		actor: EventPlayerActor,
	): Promise<ReplacePlayerResult> {
		const { event, replacement, where } = await this.prepareReplace(eventId, registrationId, input)

		let greenFeeDifference: number | null = null
		try {
			await this.drizzle.db.transaction(async (tx) => {
				await this.repository.lockRegistrations(tx, [registrationId])
				const locked = await this.repository.lockSlotsOfRegistration(tx, registrationId)
				this.assertMember(actor, locked)
				const slot = locked.find((s) => s.id === input.slotId)
				if (!slot || slot.status !== RESERVED || slot.playerId === null) {
					throw new ConflictException("The slot changed. Reload the group and try again.")
				}
				if (slot.playerId === input.playerId) {
					throw new BadRequestException(`${fullName(replacement)} is already in that slot`)
				}
				if (await this.repository.lockPlayerSlot(tx, eventId, input.playerId)) {
					throw new ConflictException(
						`${fullName(replacement)} is already registered for this event`,
					)
				}
				const [original] = await this.repository.findPlayers([slot.playerId])
				await this.repository.setSlotPlayer(tx, slot.id, input.playerId)

				greenFeeDifference = greenFeeDifferenceOf(event, original, replacement)
				if (actor.kind === "admin") {
					await this.audit.record(tx, actor.audit, {
						operation: "registration.player.replace",
						entityType: "registration",
						entityId: registrationId,
						eventId,
						before: { slotId: slot.id, playerId: slot.playerId },
						after: { slotId: slot.id, playerId: input.playerId },
					})
				}
				await this.changeLog.record(tx, {
					eventId,
					registrationId,
					action: "replace",
					actorId: actorId(actor),
					isAdmin: actor.kind === "admin",
					details: {
						droppedPlayer: fullName(original),
						addedPlayer: fullName(replacement),
						...where,
						...(greenFeeDifference ? { feeDifference: greenFeeDifference } : {}),
					},
				})
			})
		} catch (error) {
			if (isDuplicateEntry(error)) {
				throw new ConflictException(`${fullName(replacement)} is already registered for this event`)
			}
			throw error
		}

		await this.notifier.replaced(event, replacement, registrationId, greenFeeDifference)
		return { slotId: input.slotId, greenFeeDifference }
	}

	/** Swaps the players of two slots in different groups of the event; their fees go with them. */
	async swap(
		eventId: number,
		input: SwapPlayersInput,
		audit: AuditContext,
	): Promise<SwapPlayersResult> {
		const { event, a, b, regA, regB, playerA, playerB, nameA, nameB } = await this.prepareSwap(
			eventId,
			input,
		)

		await this.drizzle.db.transaction(async (tx) => {
			await this.repository.lockRegistrations(tx, [a.registrationId!, b.registrationId!])
			const [lockedA, lockedB] = this.assertSwappable(
				await this.repository.lockSlots(tx, [a.id, b.id]),
				eventId,
				input,
			)
			if (
				lockedA.playerId !== a.playerId ||
				lockedB.playerId !== b.playerId ||
				lockedA.registrationId !== a.registrationId ||
				lockedB.registrationId !== b.registrationId
			) {
				throw new ConflictException("A slot changed. Reload and try again.")
			}
			const fees = await this.repository.lockFeesOfSlots(tx, [a.id, b.id])
			await this.repository.setSlotPlayer(tx, a.id, null)
			await this.repository.setSlotPlayer(tx, b.id, null)
			await this.repository.setSlotPlayer(tx, b.id, a.playerId)
			await this.repository.setSlotPlayer(tx, a.id, b.playerId)
			const feesOf = (slotId: number) =>
				fees.filter((f) => f.registrationSlotId === slotId).map((f) => f.id)
			const [feesA, feesB] = [feesOf(a.id), feesOf(b.id)]
			await this.repository.setFeesSlot(tx, feesA, b.id)
			await this.repository.setFeesSlot(tx, feesB, a.id)

			for (const [slot, from, to] of [
				[a, a.playerId, b.playerId],
				[b, b.playerId, a.playerId],
			] as const) {
				await this.audit.record(tx, audit, {
					operation: "registration.players.swap",
					entityType: "registration",
					entityId: slot.registrationId!,
					eventId,
					before: { slotId: slot.id, playerId: from },
					after: { slotId: slot.id, playerId: to },
				})
				await this.changeLog.record(tx, {
					eventId,
					registrationId: slot.registrationId!,
					action: "swap",
					actorId: audit.actorId,
					isAdmin: true,
					details: { player1: nameA, player2: nameB },
				})
			}
		})

		const [startA, startB] = await Promise.all([
			this.startParts(event, toSlotStart(a), regA?.registration.courseId ?? null),
			this.startParts(event, toSlotStart(b), regB?.registration.courseId ?? null),
		])
		await this.notifier.swapped(
			event,
			{ player: playerA, name: nameA, newStart: label(startB) },
			{ player: playerB, name: nameB, newStart: label(startA) },
		)
		return { playerAName: nameA, playerBName: nameB }
	}

	/** Sets a group's notes (blank clears them). */
	async updateNotes(
		eventId: number,
		registrationId: number,
		notes: string | null,
		audit: AuditContext,
	): Promise<void> {
		await this.drizzle.db.transaction(async (tx) => {
			const [group] = await this.repository.lockRegistrations(tx, [registrationId])
			if (!group || group.eventId !== eventId) {
				throw new NotFoundException(`Group ${registrationId} not found in event ${eventId}`)
			}
			await this.repository.updateNotes(tx, registrationId, notes)
			await this.audit.record(tx, audit, {
				operation: "registration.notes.update",
				entityType: "registration",
				entityId: registrationId,
				eventId,
				before: { notes: group.notes },
				after: { notes },
			})
			await this.changeLog.record(tx, {
				eventId,
				registrationId,
				action: "update_notes",
				actorId: audit.actorId,
				isAdmin: true,
				details: { notes },
			})
		})
	}

	/**
	 * Adds players to the event as a new group, signed up by the admin. Each pays the event fees
	 * given (required fees always). The registering user is the first player with an account.
	 *
	 * When payment is requested, they are emailed a request and their slots are held for
	 * expiresHours: Awaiting payment where players choose slots, Pending otherwise. Otherwise the
	 * slots are Reserved, and the fees are paid (outside Stripe), owed (an open payment, which
	 * check-in collects), or waived. Adding to the season registration makes the players members:
	 * when a requested payment is paid, otherwise now.
	 */
	async add(
		eventId: number,
		input: AddPlayersInput,
		admin: { audit: AuditContext; signedUpBy: string },
	): Promise<AddPlayersResult> {
		const { event, playerIds, players, payerUserId, charges, amountDue, courseId, candidateIds } =
			await this.prepareAdd(eventId, input)

		const now = new Date()
		const expires = new Date(now.getTime() + input.expiresHours * 3_600_000)
		const held = input.payment === "request"
		const confirmed = input.payment === "paid" || input.payment === "waived"
		const names = players.map(fullName)
		const paymentAmount = amountOf(input.payment, amountDue)

		const ids = await this.drizzle.db.transaction(async (tx) => {
			for (const p of players) {
				if (await this.repository.lockPlayerSlot(tx, eventId, p.id)) {
					throw new ConflictException(`${fullName(p)} is already registered for this event`)
				}
			}
			const open = (await this.repository.lockSlots(tx, candidateIds))
				.filter((s) => s.status === AVAILABLE)
				.sort((a, b) => a.slot - b.slot || a.id - b.id)
			if (event.canChoose && open.length < players.length) {
				throw new ConflictException(
					`That start has room for ${open.length}, not ${players.length}. Choose another start.`,
				)
			}

			const registrationId = await this.repository.insertRegistration(tx, {
				eventId,
				courseId,
				userId: payerUserId,
				signedUpBy: admin.signedUpBy,
				expires: held ? toDbString(expires) : null,
				createdDate: toDbString(now),
				notes: input.notes,
			})
			const paymentId = await this.repository.insertPayment(tx, {
				paymentCode: input.payment === "paid" ? input.paidBy! : PAYMENT_CODES[input.payment],
				eventId,
				userId: payerUserId,
				paymentAmount: paymentAmount.toFixed(2),
				transactionFee: held ? amountDue.transactionFee.toFixed(2) : "0.00",
				confirmed: confirmed ? 1 : 0,
				...(input.payment === "paid"
					? { paymentKey: "admin", paymentDate: toDbString(now), confirmDate: toDbString(now) }
					: {}),
				notificationType: held
					? NotificationTypeChoices.SIGNUP_CONFIRMATION
					: NotificationTypeChoices.ADMIN,
			})

			for (const [i, p] of players.entries()) {
				let slotId: number
				if (event.canChoose) {
					slotId = open[i].id
					const status = held ? RegistrationStatusChoices.AWAITING_PAYMENT : RESERVED
					if (!(await this.repository.claimSlot(tx, slotId, p.id, registrationId, status))) {
						throw new ConflictException("That start was just taken. Choose another start.")
					}
				} else {
					slotId = await this.repository.insertSlot(tx, {
						eventId,
						playerId: p.id,
						sessionId: input.sessionId ?? null,
						registrationId,
						status: held ? RegistrationStatusChoices.PENDING : RESERVED,
						startingOrder: 0,
						slot: 0,
					})
				}
				await this.repository.insertFees(
					tx,
					charges[i].map((c) => ({
						isPaid: input.payment === "paid" ? 1 : 0,
						eventFeeId: c.eventFeeId,
						paymentId,
						registrationSlotId: slotId,
						amount: c.amount.toFixed(2),
					})),
				)
			}

			if (event.eventType === EventTypeChoices.SEASON_REGISTRATION && !held) {
				await this.repository.markMembers(tx, playerIds, new Date(event.startDate).getFullYear())
			}
			await this.audit.record(tx, admin.audit, {
				operation: "registration.players.add",
				entityType: "registration",
				entityId: registrationId,
				eventId,
				before: { playerIds: [] },
				after: {
					playerIds,
					payment: input.payment,
					...(input.payment === "paid" ? { paidBy: input.paidBy } : {}),
					amount: paymentAmount,
				},
			})
			await this.changeLog.record(tx, {
				eventId,
				registrationId,
				action: "admin_create",
				actorId: admin.audit.actorId,
				isAdmin: true,
				details: { players: names, signedUpBy: admin.signedUpBy },
			})
			return { registrationId, paymentId }
		})

		// Read before the add, which may have moved the players to this season.
		const returning = players.filter((p) => p.lastSeason === event.season - 1).map((p) => p.id)
		await this.notifier.added(eventId, ids.registrationId, ids.paymentId, input.payment, returning)
		return ids
	}

	// ==================== PREVIEWS ====================
	// What a change would do, with the same checks it makes, changing nothing (for the CLI's and
	// MCP's dry runs). A change can still be refused if the group changes before it is made.

	async planDrop(
		eventId: number,
		registrationId: number,
		input: DropPlayersInput,
	): Promise<DropPlayersPlan> {
		const { event, groupSlots, toRefund, names, groupFees, fees, heldSlotIds } =
			await this.prepareDrop(eventId, registrationId, input, true)
		const passedOn = this.teamFeesToPassOn(
			event,
			input.slotIds,
			groupSlots.map((s) => s.slot),
			groupFees.map((f) => f.fee),
		)
		const nameOf = (slotId: number | null) =>
			fullName(groupSlots.find((s) => s.slot.id === slotId) ?? { firstName: "", lastName: "" })
		const planned = (f: (typeof fees)[number]) => ({
			feeId: f.fee.id,
			player: nameOf(f.fee.registrationSlotId),
			feeTypeName: f.feeTypeName,
			amount: Number(f.fee.amount),
		})
		const refunds = fees.filter((f) => toRefund.has(f.fee.id)).map(planned)
		return {
			registrationId,
			players: names,
			slotsBecome: event.canChoose ? "available" : "removed",
			endsMembership:
				event.eventType === EventTypeChoices.SEASON_REGISTRATION &&
				input.slotIds.some((id) => !heldSlotIds.includes(id)),
			refunds,
			refundTotal: refunds.reduce((sum, f) => sum + f.amount, 0),
			notRefunded: fees.filter((f) => f.fee.isPaid && !toRefund.has(f.fee.id)).map(planned),
			withdrawn: fees
				.filter(
					(f) =>
						!f.fee.isPaid &&
						(heldSlotIds.includes(f.fee.registrationSlotId!) || f.paymentCode === PAY_LATER) &&
						!passedOn.has(f.fee.id),
				)
				.map(planned),
		}
	}

	async planMove(
		eventId: number,
		registrationId: number,
		input: MovePlayersInput,
	): Promise<MovePlayersPlan> {
		const { groupSlots, sources, candidateIds, from, to, crossCourse } = await this.prepareMove(
			eventId,
			registrationId,
			input,
		)
		const open = (await this.repository.findSlots(candidateIds)).filter(
			(s) => s.status === AVAILABLE,
		)
		if (open.length < sources.length) {
			throw new ConflictException(
				`That start has room for ${open.length}, not ${sources.length}. Choose another start.`,
			)
		}
		return {
			players: groupSlots.filter((s) => input.slotIds.includes(s.slot.id)).map(fullName),
			from: label(from),
			to: label(to),
			newGroup: crossCourse,
		}
	}

	async planReplace(
		eventId: number,
		registrationId: number,
		input: ReplacePlayerInput,
	): Promise<ReplacePlayerPlan> {
		const { event, current, replacement } = await this.prepareReplace(
			eventId,
			registrationId,
			input,
		)
		const { slot } = current
		if (slot.status !== RESERVED || slot.playerId === null) {
			throw new BadRequestException(`Slot ${slot.id} has no registered player`)
		}
		if (slot.playerId === input.playerId) {
			throw new BadRequestException(`${fullName(replacement)} is already in that slot`)
		}
		if (await this.registrations.findRegistrationIdByEventAndPlayer(eventId, input.playerId)) {
			throw new ConflictException(`${fullName(replacement)} is already registered for this event`)
		}
		const [original] = await this.repository.findPlayers([slot.playerId])
		return {
			slotId: slot.id,
			from: fullName(original),
			to: fullName(replacement),
			greenFeeDifference: greenFeeDifferenceOf(event, original, replacement),
		}
	}

	async planSwap(eventId: number, input: SwapPlayersInput): Promise<SwapPlayersPlan> {
		const { event, a, b, regA, regB, nameA, nameB } = await this.prepareSwap(eventId, input)
		const [startA, startB] = await Promise.all([
			this.startParts(event, toSlotStart(a), regA?.registration.courseId ?? null),
			this.startParts(event, toSlotStart(b), regB?.registration.courseId ?? null),
		])
		return {
			playerA: { name: nameA, from: label(startA), to: label(startB) },
			playerB: { name: nameB, from: label(startB), to: label(startA) },
		}
	}

	async planAdd(eventId: number, input: AddPlayersInput): Promise<AddPlayersPlan> {
		const { event, players, payerUserId, charges, amountDue, courseId, candidateIds } =
			await this.prepareAdd(eventId, input)
		for (const p of players) {
			if (await this.registrations.findRegistrationIdByEventAndPlayer(eventId, p.id)) {
				throw new ConflictException(`${fullName(p)} is already registered for this event`)
			}
		}
		if (event.canChoose) {
			const open = (await this.repository.findSlots(candidateIds)).filter(
				(s) => s.status === AVAILABLE,
			)
			if (open.length < players.length) {
				throw new ConflictException(
					`That start has room for ${open.length}, not ${players.length}. Choose another start.`,
				)
			}
		}
		const feeName = (id: number) =>
			event.eventFees.find((f) => f.id === id)?.feeType?.name ?? `Fee ${id}`
		const start = input.start ? await this.startParts(event, input.start, courseId) : null
		return {
			players: players.map((p, i) => ({
				name: fullName(p),
				fees: charges[i].map((c) => ({ feeTypeName: feeName(c.eventFeeId), amount: c.amount })),
			})),
			registeredTo: fullName(players.find((p) => p.userId === payerUserId)!),
			start: start ? label(start) : null,
			slotsBecome: input.payment === "request" ? "held" : "reserved",
			amountDue: input.payment === "paid" ? 0 : amountOf(input.payment, amountDue),
			becomeMembers: event.eventType === EventTypeChoices.SEASON_REGISTRATION,
			eventFees: event.eventFees.map((f) => ({
				id: f.id,
				feeTypeName: feeName(f.id),
				amount: f.amount,
				isRequired: f.isRequired,
			})),
		}
	}

	// ==================== PREPARATION ====================
	// Each change's checks before its transaction, shared with its preview.

	private async prepareDrop(
		eventId: number,
		registrationId: number,
		input: DropPlayersInput,
		allowHeld: boolean,
	) {
		const { registration } = await this.findGroup(eventId, registrationId)
		const event = await this.events.getCompleteClubEventById(eventId, false)
		const groupSlots = await this.repository.findGroupSlots(registrationId)
		// Who is in each slot, and where each fee to refund is, before refunding: the drop must
		// find the same under its lock, or a change made meanwhile (a swap, say) would drop
		// someone else.
		const heldSlotIds = allowHeld
			? groupSlots
					.filter(({ slot }) => input.slotIds.includes(slot.id) && HELD.includes(slot.status))
					.map(({ slot }) => slot.id)
			: []
		const players = new Map(
			this.assertDroppable(
				groupSlots.map((s) => s.slot),
				input.slotIds,
				heldSlotIds,
			).map((s) => [s.id, s.playerId]),
		)
		const groupFees = await this.repository.findFeesOfSlots(groupSlots.map((s) => s.slot.id))
		const fees = groupFees.filter((f) => input.slotIds.includes(f.fee.registrationSlotId!))
		if (registration.expires !== null && registration.expires > toDbString(new Date())) {
			// Without a payment request or a started payment, a member is still signing up. A player
			// with no fees of their own (a teammate has the team's) goes by the group's payment.
			const signingUp = heldSlotIds.some((id) => {
				const own = fees.filter((f) => f.fee.registrationSlotId === id)
				return !(own.length ? own : groupFees).some(
					(f) => !f.fee.isPaid && (f.paymentCode === REQUESTED || isPaymentIntentId(f.paymentCode)),
				)
			})
			if (signingUp) {
				throw new ConflictException(
					"The player is still signing up. Their hold ends by itself if they don't finish.",
				)
			}
		}
		const toRefund = this.feesToRefund(input, fees)
		const names = groupSlots.filter((s) => input.slotIds.includes(s.slot.id)).map(fullName)
		return { event, groupSlots, players, groupFees, fees, toRefund, names, heldSlotIds }
	}

	/** Cancels the online payments started for a group's held slots, returning their codes. */
	private async closeOpenPayments(slotIds: number[]): Promise<Set<string>> {
		const closed = new Set<string>()
		for (const slotId of slotIds) {
			for (const p of await this.inspector.findPaymentsOfSlot(this.drizzle.db, slotId, false)) {
				if (p.confirmed || !isPaymentIntentId(p.paymentCode) || closed.has(p.paymentCode)) continue
				let done: boolean
				try {
					done = await closePaymentIntent(this.stripe, p.paymentCode)
				} catch (error) {
					this.logger.error(`Could not close online payment ${p.paymentCode}`, error)
					throw new BadGatewayException(
						"An unfinished online payment couldn't be closed, so nobody was dropped. Try again.",
					)
				}
				if (!done) {
					throw new ConflictException(
						"The player just paid online, so nobody was dropped. Reload the group in a minute.",
					)
				}
				closed.add(p.paymentCode)
			}
		}
		return closed
	}

	/**
	 * Takes the unpaid fees of dropped players off the group's payment request, or off what they
	 * were to settle later. A required team fee passes to a teammate instead. A payment left with
	 * no fees is deleted; otherwise the others on it can still pay, for the lower amount. Returns
	 * the ids of the fees it dealt with, and the requests of the players still held.
	 */
	private async withdrawFees(
		tx: MySql2Database,
		event: ClubEvent,
		slotIds: number[],
		groupSlots: RegistrationSlotRow[],
		closed: Set<string>,
	): Promise<{ settled: Set<number>; requests: PaymentRow[] }> {
		const settled = new Set<number>()
		const requests: PaymentRow[] = []
		const heldIds = heldPlayers(groupSlots).map((s) => s.id)
		const droppingHeld = heldIds.some((id) => slotIds.includes(id))
		const stillHeld = heldIds.some((id) => !slotIds.includes(id))
		const payments = new Map<number, PaymentRow>()
		for (const id of new Set([...slotIds, ...(droppingHeld ? heldIds : [])])) {
			for (const p of await this.inspector.findPaymentsOfSlot(tx, id, true)) {
				if (heldIds.includes(id) || p.paymentCode === PAY_LATER) payments.set(p.id, p)
			}
		}
		for (const p of payments.values()) {
			if (p.confirmed) {
				throw new ConflictException("The player was just paid for. Reload the group.")
			}
			const started = isPaymentIntentId(p.paymentCode)
			if (started && !closed.has(p.paymentCode)) {
				throw new ConflictException("The player just started paying online. Reload the group.")
			}
			const fees = await this.checkIn.feesOfPayment(tx, p.id)
			const passedOn = this.teamFeesToPassOn(event, slotIds, groupSlots, fees)
			for (const [feeId, slotId] of passedOn) {
				await this.repository.setFeesSlot(tx, [feeId], slotId)
				settled.add(feeId)
			}
			const isDropped = (f: (typeof fees)[number]) =>
				!f.isPaid &&
				!passedOn.has(f.id) &&
				f.registrationSlotId !== null &&
				slotIds.includes(f.registrationSlotId)
			const dropped = fees.filter(isDropped).map((f) => f.id)
			await this.checkIn.deleteFees(tx, dropped)
			dropped.forEach((id) => settled.add(id))
			const left = fees.filter((f) => !isDropped(f))
			if (left.length === 0) {
				await this.checkIn.deletePayment(tx, p.id)
				continue
			}
			const due = calculateAmountDue(left.map((f) => Number(f.amount)))
			const paymentCode = started ? (stillHeld ? REQUESTED : "pending") : p.paymentCode
			await this.checkIn.updatePayment(tx, p.id, {
				paymentAmount: due.subtotal.toFixed(2),
				transactionFee: p.paymentCode === PAY_LATER ? "0.00" : due.transactionFee.toFixed(2),
				...(started ? { paymentCode, paymentKey: null } : {}),
			})
			if (stillHeld && paymentCode === REQUESTED) requests.push(p)
		}
		return { settled, requests }
	}

	/**
	 * The unpaid required team fees of players being dropped that a teammate takes over: each fee's
	 * id, with the teammate's slot.
	 */
	private teamFeesToPassOn(
		event: ClubEvent,
		droppedSlotIds: number[],
		groupSlots: RegistrationSlotRow[],
		fees: { id: number; eventFeeId: number; registrationSlotId: number | null; isPaid: number }[],
	): Map<number, number> {
		const passedOn = new Map<number, number>()
		const members = groupSlots.flatMap((s) =>
			s.playerId === null
				? []
				: [{ slotId: s.id, registrationId: s.registrationId!, slot: s.slot, playerId: s.playerId }],
		)
		const heldIds = heldPlayers(groupSlots).map((s) => s.id)
		const teams = teamsOf(members, [], event.teamSize ?? 1)
		for (const fee of fees) {
			const slotId = fee.registrationSlotId
			if (fee.isPaid || slotId === null || !droppedSlotIds.includes(slotId)) continue
			const eventFee = event.eventFees?.find((f) => f.id === fee.eventFeeId)
			if (!eventFee?.isRequired || !isTeamFee(event, eventFee.feeType?.name ?? "")) continue
			const teammate = teams
				.get(slotId)
				?.find(
					(m) =>
						!droppedSlotIds.includes(m.slotId) &&
						heldIds.includes(m.slotId) === heldIds.includes(slotId),
				)
			if (teammate) passedOn.set(fee.id, teammate.slotId)
		}
		return passedOn
	}

	private async prepareMove(eventId: number, registrationId: number, input: MovePlayersInput) {
		const { registration } = await this.findGroup(eventId, registrationId)
		const event = await this.events.getEventById(eventId)
		if (!event.canChoose) {
			throw new BadRequestException("Players don't choose a start for this event")
		}
		const destination = await this.repository.findHole(input.holeId)
		if (!destination) throw new BadRequestException(`Hole ${input.holeId} not found`)
		if (getRegistrationWindow(event) === "priority" && event.signupWaves) {
			const wave = getStartingWave(event, input.startingOrder, destination.holeNumber)
			if (wave > getCurrentWave(event)) throw new EventRegistrationWaveError(wave)
		}
		const groupSlots = await this.repository.findGroupSlots(registrationId)
		const sources = this.assertDroppable(
			groupSlots.map((s) => s.slot),
			input.slotIds,
		)
		const candidateIds = (
			await this.repository.findSlotIdsAtStart(eventId, input.holeId, input.startingOrder)
		).filter((id) => !input.slotIds.includes(id))
		const from = await this.startParts(event, toSlotStart(sources[0]), registration.courseId)
		const to = await this.startParts(event, input, destination.courseId)
		const crossCourse = registration.courseId !== destination.courseId
		return { event, destination, groupSlots, sources, candidateIds, from, to, crossCourse }
	}

	private async prepareReplace(eventId: number, registrationId: number, input: ReplacePlayerInput) {
		const { registration } = await this.findGroup(eventId, registrationId)
		const event = await this.events.getCompleteClubEventById(eventId, false)
		const groupSlots = await this.repository.findGroupSlots(registrationId)
		const current = groupSlots.find((s) => s.slot.id === input.slotId)
		if (!current) throw new BadRequestException(`Slot ${input.slotId} is not in this group`)
		const [replacement] = await this.repository.findPlayers([input.playerId])
		if (!replacement) throw new NotFoundException(`Player ${input.playerId} not found`)
		const where = await this.startParts(event, toSlotStart(current.slot), registration.courseId)
		return { event, current, replacement, where }
	}

	private async prepareSwap(eventId: number, input: SwapPlayersInput) {
		const event = await this.events.getEventById(eventId)
		const [a, b] = this.assertSwappable(
			await this.repository.findSlots([input.slotAId, input.slotBId]),
			eventId,
			input,
		)
		const [regA, regB] = await Promise.all([
			this.repository.findRegistration(a.registrationId!),
			this.repository.findRegistration(b.registrationId!),
		])
		const players = await this.repository.findPlayers([a.playerId!, b.playerId!])
		const playerA = players.find((p) => p.id === a.playerId)!
		const playerB = players.find((p) => p.id === b.playerId)!
		return {
			event,
			a,
			b,
			regA,
			regB,
			playerA,
			playerB,
			nameA: fullName(playerA),
			nameB: fullName(playerB),
		}
	}

	private async prepareAdd(eventId: number, input: AddPlayersInput) {
		if (input.payment === "paid" && !input.paidBy) {
			throw new BadRequestException("Say how the fees were paid")
		}
		const event = await this.events.getCompleteClubEventById(eventId, false)
		const playerIds = input.players.map((p) => p.playerId)
		if (new Set(playerIds).size !== playerIds.length) {
			throw new BadRequestException("Each player may be added once")
		}
		const rows = await this.repository.findPlayers(playerIds)
		const players = playerIds.map((id) => {
			const row = rows.find((r) => r.id === id)
			if (!row) throw new NotFoundException(`Player ${id} not found`)
			return row
		})
		const payerUserId = players.map((p) => p.userId).find((u): u is number => u !== null)
		if (payerUserId === undefined) {
			throw new BadRequestException(
				"None of the players has an account, so there is no one to register them under",
			)
		}

		const session = event.sessions?.find((s) => s.id === input.sessionId)
		if (input.sessionId && !event.canChoose && !session) {
			throw new BadRequestException(`Session ${input.sessionId} is not a session of this event`)
		}

		// Each player's fees and amounts; required fees are always paid. One player pays a team fee:
		// the first on the team (players in the order given) who has it.
		const date = new Date(event.startDate)
		const required = event.eventFees.filter((f) => f.isRequired).map((f) => f.id)
		const teamFees = new Set<string>()
		const charges = input.players.map(({ playerId, feeIds }, i) =>
			[...new Set([...required, ...feeIds])].flatMap((feeId) => {
				const fee = event.eventFees.find((f) => f.id === feeId)
				if (!fee) throw new BadRequestException(`Fee ${feeId} is not a fee of this event`)
				if (isTeamFee(event, fee.feeType?.name ?? "")) {
					const key = `${Math.floor(i / event.teamSize)}-${feeId}`
					if (teamFees.has(key)) return []
					teamFees.add(key)
				}
				const amount =
					session?.feeOverrides.find((o) => o.eventFeeId === feeId)?.amount ??
					getAmount(fee, toPlayer(players[i]), date)
				return [{ playerId, eventFeeId: fee.id, amount }]
			}),
		)
		const amountDue = calculateAmountDue(charges.flat().map((c) => c.amount))

		let courseId: number | null = null
		let candidateIds: number[] = []
		if (event.canChoose) {
			if (!input.start) throw new BadRequestException("Choose a start")
			const hole = await this.repository.findHole(input.start.holeId)
			if (!hole) throw new BadRequestException(`Hole ${input.start.holeId} not found`)
			courseId = hole.courseId
			candidateIds = await this.repository.findSlotIdsAtStart(
				eventId,
				input.start.holeId,
				input.start.startingOrder,
			)
		}
		return { event, playerIds, players, payerUserId, charges, amountDue, courseId, candidateIds }
	}

	// ==================== HELPERS ====================

	private async findGroup(eventId: number, registrationId: number) {
		const found = await this.repository.findRegistration(registrationId)
		if (!found || found.registration.eventId !== eventId) {
			throw new NotFoundException(`Group ${registrationId} not found in event ${eventId}`)
		}
		return found
	}

	/**
	 * The group's slots being dropped or moved: each given once, in the group, with a player, and
	 * Reserved (or one of those allowed to be held for payment).
	 */
	private assertDroppable(
		groupSlots: RegistrationSlotRow[],
		slotIds: number[],
		heldSlotIds: number[] = [],
	): RegistrationSlotRow[] {
		if (new Set(slotIds).size !== slotIds.length) {
			throw new BadRequestException("Each slot may be given once")
		}
		return slotIds.map((id) => {
			const slot = groupSlots.find((s) => s.id === id)
			if (!slot) throw new BadRequestException(`Slot ${id} is not in this group`)
			const held = heldSlotIds.includes(id) && HELD.includes(slot.status)
			if ((slot.status !== RESERVED && !held) || slot.playerId === null) {
				throw new BadRequestException(`Slot ${id} has no registered player`)
			}
			return slot
		})
	}

	/** A member may change only a group they are in. */
	private assertMember(actor: EventPlayerActor, groupSlots: RegistrationSlotRow[]): void {
		if (actor.kind === "member" && !groupSlots.some((s) => s.playerId === actor.playerId)) {
			throw new ForbiddenException("You are not in this group")
		}
	}

	/**
	 * The fees to refund, by fee id, with the slot each is on. Each must be on a player being
	 * dropped and paid through Stripe; a $0 fee needs no refund and is left out.
	 */
	private feesToRefund(
		input: DropPlayersInput,
		fees: Awaited<ReturnType<EventPlayerRepository["findFeesOfSlots"]>>,
	): Map<number, number> {
		const toRefund = new Map<number, number>()
		for (const id of input.refundFeeIds) {
			const found = fees.find((f) => f.fee.id === id)
			if (!found) throw new BadRequestException(`Fee ${id} is not on a player being dropped`)
			if (!found.fee.isPaid || !isPaymentIntentId(found.paymentCode)) {
				throw new BadRequestException(
					`Fee ${id} was not paid through Stripe, so it can't be refunded here. Settle it directly.`,
				)
			}
			if (isRefundable(found.fee, found.paymentCode)) {
				toRefund.set(id, found.fee.registrationSlotId!)
			}
		}
		return toRefund
	}

	private assertSwappable(
		rows: RegistrationSlotRow[],
		eventId: number,
		input: SwapPlayersInput,
	): [RegistrationSlotRow, RegistrationSlotRow] {
		const a = rows.find((s) => s.id === input.slotAId)
		const b = rows.find((s) => s.id === input.slotBId)
		for (const [id, slot] of [
			[input.slotAId, a],
			[input.slotBId, b],
		] as const) {
			if (!slot || slot.eventId !== eventId) {
				throw new NotFoundException(`Slot ${id} not found in event ${eventId}`)
			}
			if (slot.status !== RESERVED || slot.playerId === null || slot.registrationId === null) {
				throw new BadRequestException(`Slot ${id} has no registered player`)
			}
		}
		if (a!.registrationId === b!.registrationId) {
			throw new BadRequestException("Both players are in the same group")
		}
		return [a!, b!]
	}

	private async startParts(
		event: ClubEvent,
		slot: SlotStart,
		courseId: number | null,
	): Promise<StartParts> {
		if (courseId === null) return {}
		const course = await this.courses.findCourseWithHolesById(courseId)
		const start = startOf(event, slot, course.holes)
		return start ? { course: course.name, start } : { course: course.name }
	}
}

/** The amount of an added group's payment: only a requested one has the online transaction fee. */
function amountOf(payment: AddPlayersPayment, due: AmountDue): number {
	if (payment === "waived") return 0
	return payment === "request" ? due.total : due.subtotal
}

/** The replacement's greens fee less the original player's; null when the event has none. */
function greenFeeDifferenceOf(
	event: CompleteClubEvent,
	original: PlayerRow,
	replacement: PlayerRow,
): number | null {
	const greens = event.eventFees.find((f) => f.feeType?.code === "GREENS")
	if (!greens) return null
	const date = new Date(event.startDate)
	return (
		getAmount(greens, toPlayer(replacement), date) - getAmount(greens, toPlayer(original), date)
	)
}

/** A fee that can be refunded through Stripe: paid, through Stripe, and more than $0. */
function isRefundable(fee: { isPaid: number; amount: string }, paymentCode: string): boolean {
	return Boolean(fee.isPaid) && isPaymentIntentId(paymentCode) && Number(fee.amount) > 0
}

function toSlotStart(slot: RegistrationSlotRow): SlotStart {
	return { holeId: slot.holeId ?? undefined, startingOrder: slot.startingOrder }
}

function isDuplicateEntry(error: unknown): boolean {
	const code = (e: unknown) => (e as { code?: string } | null)?.code
	return (
		code(error) === "ER_DUP_ENTRY" || code((error as { cause?: unknown })?.cause) === "ER_DUP_ENTRY"
	)
}
