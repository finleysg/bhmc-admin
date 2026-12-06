import {
	AgeRestrictionTypeChoices,
	EventStatusChoices,
	EventTypeChoices,
	RegistrationStatusChoices,
	RegistrationTypeChoices,
	StartTypeChoices,
	type AdminRole,
	type DjangoUser,
	ADMIN_ROLE_GROUPS,
} from "@repo/domain/types"

import { pbkdf2Sync } from "crypto"
import { eq, inArray } from "drizzle-orm"

import {
	authGroup,
	authUser,
	authUserGroups,
	course,
	event,
	eventCourses,
	eventFee,
	feeType,
	hole,
	payment,
	player,
	registration,
	registrationFee,
	registrationSlot,
	tee,
} from "../../../src/database"
import { testDb } from "./db"

let seq = 0
const next = () => ++seq
const now = () => new Date().toISOString().slice(0, 19).replace("T", " ")

export interface TestUser extends DjangoUser {
	playerId: number
}

/** A Django-format password hash (pbkdf2_sha256, few iterations to keep tests fast). */
export function djangoPassword(password: string): string {
	const salt = "integrationsalt"
	const hash = pbkdf2Sync(password, salt, 1000, 32, "sha256").toString("base64")
	return `pbkdf2_sha256$1000$${salt}$${hash}`
}

/**
 * Creates an auth_user and its player. `roles` become the user's groups, both in
 * auth_user_groups and as returned by the (faked) Django token check. Without a
 * `password` the user has Django's unusable password.
 */
export async function createUser(
	options: { roles?: AdminRole[]; superuser?: boolean; staff?: boolean; password?: string } = {},
): Promise<TestUser> {
	const n = next()
	const email = `user${n}@example.com`
	const db = testDb()
	const [userRow] = await db.insert(authUser).values({
		password: options.password ? djangoPassword(options.password) : "!",
		isSuperuser: options.superuser ? 1 : 0,
		username: email,
		firstName: "Test",
		lastName: `User${n}`,
		email,
		isStaff: options.staff ? 1 : 0,
		isActive: 1,
		dateJoined: now(),
	})
	const groupNames = (options.roles ?? []).map((role) => ADMIN_ROLE_GROUPS[role])
	if (groupNames.length > 0) {
		const groups = await db.select().from(authGroup).where(inArray(authGroup.name, groupNames))
		await db
			.insert(authUserGroups)
			.values(groups.map((g) => ({ userId: userRow.insertId, groupId: g.id })))
	}
	const [playerRow] = await db.insert(player).values({
		firstName: "Test",
		lastName: `User${n}`,
		email,
		tee: "Club",
		saveLastCard: 0,
		isMember: 1,
		userId: userRow.insertId,
	})
	return {
		id: userRow.insertId,
		email,
		firstName: "Test",
		lastName: `User${n}`,
		isActive: true,
		isStaff: options.staff ?? false,
		isSuperuser: options.superuser ?? false,
		ghin: null,
		birthDate: null,
		playerId: playerRow.insertId,
		groups: groupNames,
	}
}

/**
 * Creates a scheduled weeknight event where players choose their slots, with
 * what the API requires of such an event: a course (holes and tees) and a fee.
 */
export async function createEvent(overrides: Partial<typeof event.$inferInsert> = {}) {
	const n = next()
	const db = testDb()
	const values: typeof event.$inferInsert = {
		eventType: EventTypeChoices.WEEKNIGHT,
		name: `Test Event ${n}`,
		registrationType: RegistrationTypeChoices.MEMBER,
		canChoose: 1,
		ghinRequired: 0,
		startDate: "2027-05-05",
		startTime: "3:00 PM",
		startType: StartTypeChoices.TEETIMES,
		status: EventStatusChoices.SCHEDULED,
		season: 2027,
		starterTimeInterval: 0,
		teamSize: 1,
		groupSize: 4,
		ageRestrictionType: AgeRestrictionTypeChoices.NONE,
		...overrides,
	}
	const [eventRow] = await db.insert(event).values(values)
	const eventId = eventRow.insertId

	const [courseRow] = await db.insert(course).values({ name: `Course ${n}`, numberOfHoles: 9 })
	const courseId = courseRow.insertId
	await db.insert(hole).values({ courseId, holeNumber: 1, par: 4 })
	await db.insert(tee).values({ courseId, name: "Club" })
	await db.insert(eventCourses).values({ eventId, courseId })

	const [feeTypeRow] = await db
		.insert(feeType)
		.values({ name: `Green Fee ${n}`, code: "GF", payout: "Passthru", restriction: "None" })
	await db.insert(eventFee).values({
		eventId,
		feeTypeId: feeTypeRow.insertId,
		amount: "15.00",
		isRequired: 1,
		displayOrder: 1,
	})

	return { id: eventId, courseId, ...values }
}

/** Creates a registration with one Reserved slot per player. */
export async function createRegistration(eventId: number, players: TestUser[]) {
	const db = testDb()
	const [regRow] = await db.insert(registration).values({
		eventId,
		userId: players[0].id,
		signedUpBy: `${players[0].firstName} ${players[0].lastName}`,
		createdDate: now(),
	})
	const slotIds: number[] = []
	for (const [i, p] of players.entries()) {
		const [slotRow] = await db.insert(registrationSlot).values({
			eventId,
			registrationId: regRow.insertId,
			playerId: p.playerId,
			status: RegistrationStatusChoices.RESERVED,
			startingOrder: 0,
			slot: i,
		})
		slotIds.push(slotRow.insertId)
	}
	return { id: regRow.insertId, slotIds }
}

/** The event's first course and its hole (createEvent makes one of each). */
export async function holeOf(courseId: number) {
	const [row] = await testDb().select().from(hole).where(eq(hole.courseId, courseId))
	return row
}

/** Puts a registration at a start: its course, and each slot's hole and starting order. */
export async function placeGroup(
	registrationId: number,
	courseId: number,
	holeId: number,
	startingOrder: number,
) {
	const db = testDb()
	await db.update(registration).set({ courseId }).where(eq(registration.id, registrationId))
	await db
		.update(registrationSlot)
		.set({ holeId, startingOrder })
		.where(eq(registrationSlot.registrationId, registrationId))
}

/** Creates `count` Available slots at a start. */
export async function createStart(
	eventId: number,
	holeId: number,
	startingOrder: number,
	count: number,
) {
	const slotIds: number[] = []
	for (let i = 0; i < count; i++) {
		const [row] = await testDb().insert(registrationSlot).values({
			eventId,
			holeId,
			startingOrder,
			slot: i,
			status: RegistrationStatusChoices.AVAILABLE,
		})
		slotIds.push(row.insertId)
	}
	return slotIds
}

/** A confirmed payment of the event's fee for a slot, through Stripe unless `code` says otherwise. */
export async function payFee(
	eventId: number,
	user: TestUser,
	slotId: number,
	options: { code?: string; amount?: string } = {},
) {
	const db = testDb()
	const [fee] = await db.select().from(eventFee).where(eq(eventFee.eventId, eventId))
	const [p] = await db.insert(payment).values({
		paymentCode: options.code ?? `pi_test_${next()}`,
		paymentKey: "secret",
		confirmed: 1,
		eventId,
		userId: user.id,
		paymentAmount: "15.00",
		transactionFee: "0.74",
		paymentDate: now(),
	})
	const [f] = await db.insert(registrationFee).values({
		isPaid: 1,
		eventFeeId: fee.id,
		paymentId: p.insertId,
		registrationSlotId: slotId,
		amount: options.amount ?? "15.00",
	})
	return { paymentId: p.insertId, feeId: f.insertId }
}
