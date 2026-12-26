/** Club records maintained on the admin site (admin modernization slice 9). */

import type { FeeType } from "./events/event-fee"

/** A player named on a record. */
export interface RecordPlayer {
	id: number
	firstName: string
	lastName: string
}

/** A hole in one. */
export interface Ace {
	id: number
	season: number
	holeName: string
	player: RecordPlayer
	/** ISO date (YYYY-MM-DD), when known. */
	shotDate: string | null
}

export interface BoardMember {
	id: number
	player: RecordPlayer
	role: string
	/** The last season of the member's term. */
	termExpires: number
}

/** One season's Dam Cup result. */
export interface DamCupResult {
	id: number
	season: number
	goodGuys: number
	badGuys: number
	site: string
}

/** A fee type with how many event fees use it. */
export interface FeeTypeUsage extends FeeType {
	eventFees: number
}

/** A course as the admin site lists and edits it. */
export interface CourseRecord {
	id: number
	name: string
	numberOfHoles: number
	color: string | null
	tees: { id: number; name: string; color: string | null }[]
}

/** The tabs of the public policies page, by policy type code. */
export const POLICY_TYPES = {
	P: "Policy or Procedure",
	R: "Local Rule",
	S: "Scoring and Handicap",
	N: "New Member Information",
	A: "About Us",
	F: "Payment FAQs",
} as const

export type PolicyTypeCode = keyof typeof POLICY_TYPES

export interface Policy {
	id: number
	policyType: PolicyTypeCode
	title: string
	/** Markdown. */
	description: string
}
