import { Player } from "../types"

export type AgeValue = number | "n/a"

export interface AgeResult {
	age: AgeValue // age as of "today" (or provided 'today' for deterministic calls)
	eventAge: AgeValue // age as of the event/reference date
	calendarAge: AgeValue // age at end of the year of the event/reference date (or today)
}

/**
 * Return "First Last" combination. Handles missing parts gracefully.
 */
export function getFullName(player: Player): string {
	const first = (player.firstName || "").trim()
	const last = (player.lastName || "").trim()
	if (!first && !last) return ""
	if (!first) return last
	if (!last) return first
	return `${first} ${last}`
}

function parseDate(input?: string | null): Date | null {
	if (!input) return null
	const d = new Date(input)
	if (Number.isNaN(d.getTime())) return null
	return d
}

function calculateAge(birthDate: Date, asOfDate: Date): number {
	let age = asOfDate.getUTCFullYear() - birthDate.getUTCFullYear()
	const monthDiff = asOfDate.getUTCMonth() - birthDate.getUTCMonth()
	const dayDiff = asOfDate.getUTCDate() - birthDate.getUTCDate()
	if (monthDiff < 0 || (monthDiff === 0 && dayDiff < 0)) {
		age--
	}
	return age
}

const MIN_PLAUSIBLE_AGE = 10
const MAX_PLAUSIBLE_AGE = 110

/**
 * Whether a birth date could be a member's. False when it is missing, not a real date, or gives an
 * age that points to a typo (this year instead of the birth year, or a two-digit year).
 */
export function isValidBirthDate(birthDate: string | null | undefined, today: Date): boolean {
	const bd = parseDate(birthDate)
	if (!bd) return false
	const age = calculateAge(bd, today)
	return age >= MIN_PLAUSIBLE_AGE && age <= MAX_PLAUSIBLE_AGE
}

/**
 * Whether someone born on `birthDate` (a valid date) meets the season's minimum age. The bylaws
 * require members to be that age to participate, which is judged on April 1 of the season's year.
 */
export function meetsSeasonAge(birthDate: string, minimumAge: number, season: number): boolean {
	return calculateAge(new Date(birthDate), new Date(Date.UTC(season, 3, 1))) >= minimumAge
}

/**
 * Deterministic age calculation.
 *
 * - today: required Date (caller supplies current date)
 * - referenceDate: optional Date (typically event date)
 *
 * Returns numeric ages or "n/a" when birthDate is missing/invalid/future.
 *
 * - age: age as of today
 * - eventAge: age as of referenceDate (if provided) else today
 * - calendarAge: age at end of reference year (Dec 31 of reference year) or of today if no referenceDate
 */
export function getAge(player: Player, today: Date, referenceDate?: Date): AgeResult {
	const bd = parseDate(player.birthDate)
	if (!bd) {
		return { age: "n/a", eventAge: "n/a", calendarAge: "n/a" }
	}

	// if birthDate is in the future relative to 'today', treat as invalid
	if (bd.getTime() > today.getTime()) {
		return { age: "n/a", eventAge: "n/a", calendarAge: "n/a" }
	}

	const ref = referenceDate ?? today

	const age = calculateAge(bd, today)
	const eventAge = calculateAge(bd, ref)
	const calendarEnd = new Date(Date.UTC(ref.getUTCFullYear(), 11, 31))
	const calendarAge = calculateAge(bd, calendarEnd)

	return { age, eventAge, calendarAge }
}
