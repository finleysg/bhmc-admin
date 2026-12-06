import {
	BadRequestException,
	ConflictException,
	ForbiddenException,
	HttpException,
	Inject,
	Injectable,
	NotFoundException,
} from "@nestjs/common"
import { getAmount, getStart, type SlotStart } from "@repo/domain/functions"
import {
	EventTypeChoices,
	RegistrationStatusChoices,
	type AvailableSlotGroup,
	type ClubEvent,
	type DropPlayersInput,
	type DropPlayersResult,
	type EventGroup,
	type EventPlayerRow,
	type Hole,
	type MovePlayersInput,
	type MovePlayersResult,
	type Page,
	type RegistrationSlot,
	type RegistrationStatusValue,
	type ReplacePlayerInput,
	type ReplacePlayerResult,
	type SwapPlayersInput,
	type SwapPlayersResult,
} from "@repo/domain/types"

import { AuditService, type AuditContext } from "../../audit"
import { toPage, type Paging } from "../../common"
import { CoursesService } from "../../courses"
import { toHole } from "../../courses/mappers"
import { DrizzleService, toDbString, type RegistrationSlotRow } from "../../database"
import { EventsService } from "../../events"
import { EventRegistrationWaveError } from "../errors/registration.errors"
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
	 */
	async drop(
		eventId: number,
		registrationId: number,
		input: DropPlayersInput,
		actor: EventPlayerActor,
	): Promise<DropPlayersResult> {
		await this.findGroup(eventId, registrationId)
		const event = await this.events.getCompleteClubEventById(eventId, false)
		const groupSlots = await this.repository.findGroupSlots(registrationId)
		// Who is in each slot, and where each fee to refund is, before refunding: the drop must
		// find the same under its lock, or a change made meanwhile (a swap, say) would drop
		// someone else.
		const players = new Map(
			this.assertDroppable(
				groupSlots.map((s) => s.slot),
				input.slotIds,
			).map((s) => [s.id, s.playerId]),
		)
		const toRefund = await this.feesToRefund(input)
		const names = groupSlots.filter((s) => input.slotIds.includes(s.slot.id)).map(fullName)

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

		try {
			await this.drizzle.db.transaction(async (tx) => {
				await this.repository.lockRegistrations(tx, [registrationId])
				const locked = await this.repository.lockSlotsOfRegistration(tx, registrationId)
				const dropping = this.assertDroppable(locked, input.slotIds)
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
				await this.repository.detachFees(
					tx,
					fees.map((f) => f.id),
				)
				if (event.canChoose) {
					await this.repository.freeSlots(tx, input.slotIds)
				} else {
					await this.repository.deleteSlots(tx, input.slotIds)
				}
				const playerIds = dropping.map((s) => s.playerId!)
				if (event.eventType === EventTypeChoices.SEASON_REGISTRATION) {
					await this.repository.clearMembership(tx, playerIds)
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

		this.notifier.changed(eventId)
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
		const { registration } = await this.findGroup(eventId, registrationId)
		const event = await this.events.getCompleteClubEventById(eventId, false)
		const groupSlots = await this.repository.findGroupSlots(registrationId)
		const current = groupSlots.find((s) => s.slot.id === input.slotId)
		if (!current) throw new BadRequestException(`Slot ${input.slotId} is not in this group`)
		const [replacement] = await this.repository.findPlayers([input.playerId])
		if (!replacement) throw new NotFoundException(`Player ${input.playerId} not found`)
		const where = await this.startParts(event, toSlotStart(current.slot), registration.courseId)
		const greens = event.eventFees.find((f) => f.feeType?.code === "GREENS")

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

				if (greens) {
					const date = new Date(event.startDate)
					greenFeeDifference =
						getAmount(greens, toPlayer(replacement), date) -
						getAmount(greens, toPlayer(original), date)
				}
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
		const nameA = fullName(playerA)
		const nameB = fullName(playerB)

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

	// ==================== HELPERS ====================

	private async findGroup(eventId: number, registrationId: number) {
		const found = await this.repository.findRegistration(registrationId)
		if (!found || found.registration.eventId !== eventId) {
			throw new NotFoundException(`Group ${registrationId} not found in event ${eventId}`)
		}
		return found
	}

	/** The group's slots being dropped or moved: each must be in the group, Reserved, with a player. */
	private assertDroppable(
		groupSlots: RegistrationSlotRow[],
		slotIds: number[],
	): RegistrationSlotRow[] {
		return slotIds.map((id) => {
			const slot = groupSlots.find((s) => s.id === id)
			if (!slot) throw new BadRequestException(`Slot ${id} is not in this group`)
			if (slot.status !== RESERVED || slot.playerId === null) {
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
	private async feesToRefund(input: DropPlayersInput): Promise<Map<number, number>> {
		const toRefund = new Map<number, number>()
		if (input.refundFeeIds.length === 0) return toRefund
		const fees = await this.repository.findFeesOfSlots(input.slotIds)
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
