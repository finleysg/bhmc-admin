import { and, asc, eq, inArray, sql, type SQL } from "drizzle-orm"

import { Inject, Injectable } from "@nestjs/common"
import { RegistrationTypeChoices } from "@repo/domain/types"

import { fromMysqlDatetime } from "../common"
import {
	contentTag,
	course,
	DrizzleService,
	event,
	eventCourses,
	eventFee,
	eventPairing,
	type EventRow,
	eventSession,
	eventSessionFee,
	feeType,
	hole,
	player,
	registration,
	registrationSlot,
	round,
	tee,
} from "../database"

/** All that anyone may see of a player: contact details and birth dates need a sign-in. */
const playerName = { id: player.id, first_name: player.firstName, last_name: player.lastName }

const slotColumns = {
	id: registrationSlot.id,
	event: registrationSlot.eventId,
	hole: registrationSlot.holeId,
	registration: registrationSlot.registrationId,
	session: registrationSlot.sessionId,
	starting_order: registrationSlot.startingOrder,
	slot: registrationSlot.slot,
	status: registrationSlot.status,
	player: playerName,
}

/** Read-only queries for the public site, answering in the snake_case bodies Django used. */
@Injectable()
export class PublicEventsService {
	constructor(@Inject(DrizzleService) private readonly drizzle: DrizzleService) {}

	/** Events by start date, with their courses, fees, and sessions. */
	async list(filter: { season?: number; year?: number; month?: number }) {
		const where: SQL[] = []
		if (filter.season) where.push(eq(event.season, filter.season))
		if (filter.year !== undefined) where.push(sql`YEAR(${event.startDate}) = ${filter.year}`)
		if (filter.month !== undefined) where.push(sql`MONTH(${event.startDate}) = ${filter.month}`)
		const rows = await this.drizzle.db
			.select({ event, tag: contentTag.name })
			.from(event)
			.leftJoin(contentTag, eq(contentTag.id, event.defaultTagId))
			.where(and(...where))
			.orderBy(asc(event.startDate), asc(event.id))
		if (rows.length === 0) return []

		const eventIds = rows.map((row) => row.event.id)
		const [courses, fees, sessions] = await Promise.all([
			this.courses(eventIds),
			this.fees(eventIds),
			this.sessions(eventIds),
		])
		const now = new Date()
		return rows.map(({ event: e, tag }) => ({
			id: e.id,
			name: e.name,
			rounds: e.rounds,
			ghin_required: Boolean(e.ghinRequired),
			total_groups: e.totalGroups,
			status: e.status,
			minimum_signup_group_size: e.minimumSignupGroupSize,
			maximum_signup_group_size: e.maximumSignupGroupSize,
			group_size: e.groupSize,
			start_type: e.startType,
			can_choose: Boolean(e.canChoose),
			registration_window: registrationWindow(e, now),
			external_url: e.externalUrl,
			season: e.season,
			tee_time_splits: e.teeTimeSplits,
			notes: e.notes,
			event_type: e.eventType,
			skins_type: e.skinsType,
			season_points: e.seasonPoints,
			portal_url: e.portalUrl,
			priority_signup_start: toIso(e.prioritySignupStart),
			start_date: e.startDate,
			start_time: e.startTime,
			registration_type: e.registrationType,
			signup_start: toIso(e.signupStart),
			signup_end: toIso(e.signupEnd),
			signup_waves: e.signupWaves,
			payments_end: toIso(e.paymentsEnd),
			registration_maximum: e.registrationMaximum,
			courses: courses.filter((c) => c.eventId === e.id).map((c) => c.course),
			fees: fees.filter((fee) => fee.event === e.id),
			sessions: sessions.filter((session) => session.event === e.id),
			default_tag: tag,
			starter_time_interval: e.starterTimeInterval,
			team_size: e.teamSize,
			age_restriction: e.ageRestriction,
			age_restriction_type: e.ageRestrictionType,
		}))
	}

	/** An event's slots, open ones included, by hole. */
	slots(eventId: number) {
		return this.drizzle.db
			.select(slotColumns)
			.from(registrationSlot)
			.leftJoin(player, eq(player.id, registrationSlot.playerId))
			.where(eq(registrationSlot.eventId, eventId))
			.orderBy(asc(registrationSlot.holeId), asc(registrationSlot.slot), asc(registrationSlot.id))
	}

	/** Who signed up for an event, and who signed them up. */
	async registrations(eventId: number) {
		const [rows, slots] = await Promise.all([
			this.drizzle.db
				.select({
					id: registration.id,
					event: registration.eventId,
					course: registration.courseId,
					signed_up_by: registration.signedUpBy,
					created_date: registration.createdDate,
				})
				.from(registration)
				.where(eq(registration.eventId, eventId))
				.orderBy(asc(registration.id)),
			this.slots(eventId),
		])
		return rows.map((row) => ({
			...row,
			created_date: fromMysqlDatetime(row.created_date),
			slots: slots.filter((slot) => slot.registration === row.id),
		}))
	}

	async eventIdsOf(playerId: number, season?: number): Promise<number[]> {
		const rows = await this.drizzle.db
			.select({ id: event.id })
			.from(registrationSlot)
			.innerJoin(event, eq(event.id, registrationSlot.eventId))
			.where(
				and(eq(registrationSlot.playerId, playerId), season ? eq(event.season, season) : undefined),
			)
			.orderBy(asc(event.id))
		return rows.map((row) => row.id)
	}

	pairings(eventId: number, playerId: number) {
		return this.drizzle.db
			.select({
				round_number: round.roundNumber,
				round_date: round.roundDate,
				course_name: course.name,
				hole_number: hole.holeNumber,
				tee_time: eventPairing.teeTime,
				group_ggid: eventPairing.groupGgid,
			})
			.from(eventPairing)
			.innerJoin(round, eq(round.id, eventPairing.roundId))
			.innerJoin(course, eq(course.id, eventPairing.courseId))
			.innerJoin(hole, eq(hole.id, eventPairing.holeId))
			.where(and(eq(eventPairing.eventId, eventId), eq(eventPairing.playerId, playerId)))
			.orderBy(asc(round.roundNumber))
	}

	private async courses(eventIds: number[]) {
		const db = this.drizzle.db
		const [links, holes, tees] = await Promise.all([
			db
				.select({ eventId: eventCourses.eventId, course })
				.from(eventCourses)
				.innerJoin(course, eq(course.id, eventCourses.courseId))
				.where(inArray(eventCourses.eventId, eventIds))
				.orderBy(asc(course.id)),
			db
				.select({
					id: hole.id,
					course: hole.courseId,
					hole_number: hole.holeNumber,
					par: hole.par,
				})
				.from(hole)
				.orderBy(asc(hole.holeNumber)),
			db
				.select({
					id: tee.id,
					course: tee.courseId,
					name: tee.name,
					gg_id: tee.ggId,
					color: tee.color,
				})
				.from(tee)
				.orderBy(asc(tee.id)),
		])
		return links.map(({ eventId, course: c }) => ({
			eventId,
			course: {
				id: c.id,
				name: c.name,
				number_of_holes: c.numberOfHoles,
				gg_id: c.ggId,
				color: c.color,
				holes: holes.filter((h) => h.course === c.id),
				tees: tees.filter((t) => t.course === c.id),
			},
		}))
	}

	private async fees(eventIds: number[]) {
		const rows = await this.drizzle.db
			.select({
				id: eventFee.id,
				event: eventFee.eventId,
				fee_type: {
					id: feeType.id,
					name: feeType.name,
					code: feeType.code,
					restriction: feeType.restriction,
				},
				amount: eventFee.amount,
				is_required: eventFee.isRequired,
				display_order: eventFee.displayOrder,
				override_amount: eventFee.overrideAmount,
				override_restriction: eventFee.overrideRestriction,
			})
			.from(eventFee)
			.innerJoin(feeType, eq(feeType.id, eventFee.feeTypeId))
			.where(inArray(eventFee.eventId, eventIds))
			.orderBy(asc(eventFee.displayOrder), asc(eventFee.id))
		return rows.map((row) => ({ ...row, is_required: Boolean(row.is_required) }))
	}

	private async sessions(eventIds: number[]) {
		const [sessions, overrides] = await Promise.all([
			this.drizzle.db
				.select({
					id: eventSession.id,
					event: eventSession.eventId,
					name: eventSession.name,
					registration_limit: eventSession.registrationLimit,
					display_order: eventSession.displayOrder,
				})
				.from(eventSession)
				.where(inArray(eventSession.eventId, eventIds))
				.orderBy(asc(eventSession.displayOrder)),
			this.drizzle.db
				.select({
					id: eventSessionFee.id,
					session: eventSessionFee.sessionId,
					event_fee: eventSessionFee.eventFeeId,
					amount: eventSessionFee.amount,
				})
				.from(eventSessionFee)
				.innerJoin(eventSession, eq(eventSession.id, eventSessionFee.sessionId))
				.where(inArray(eventSession.eventId, eventIds))
				.orderBy(asc(eventSessionFee.id)),
		])
		return sessions.map((session) => ({
			...session,
			fee_overrides: overrides.filter((fee) => fee.session === session.id),
		}))
	}
}

function toIso(value: string | null): string | null {
	return value === null ? null : fromMysqlDatetime(value)
}

/** Where sign-ups stand: "n/a", "future", "priority", "registration", or "past". */
function registrationWindow(row: EventRow, now: Date): string {
	if (row.registrationType === RegistrationTypeChoices.NONE) return "n/a"
	const at = (value: string | null) => (value === null ? null : new Date(fromMysqlDatetime(value)))
	const priorityStart = at(row.prioritySignupStart)
	const start = at(row.signupStart)
	const end = at(row.signupEnd)
	if (!start || !end) return "past"
	if (priorityStart && priorityStart < now && now < start) return "priority"
	if (start < now && now < end) return "registration"
	return now < start ? "future" : "past"
}
