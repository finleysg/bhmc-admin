/** An event a starter can open for check-in. */
export interface CheckInEvent {
	eventId: number
	eventName: string
	startDate: string
}

/**
 * Where a player stands on one of the event's fees:
 * - `paid`, `waived`
 * - `owed`: a required fee, or one the club asked them to pay, that isn't paid
 * - `started`: they began paying online and didn't finish
 * - `none`: optional, and not bought
 */
export type CheckInFeeState = "paid" | "waived" | "owed" | "started" | "none"

/**
 * An event fee as check-in shows it. Greens and cart fees are paid in the pro shop, so they are
 * listed only once paid.
 */
export interface CheckInFee {
	eventFeeId: number
	name: string
	/** What this player pays for it, in dollars. */
	amount: number
	state: CheckInFeeState
	/** For a fee one player pays for the team: the teammates' names. */
	teammates: string[]
	/** The teammate who paid it, when it wasn't this player. */
	paidBy: string | null
}

/** Cash recorded at check-in, which can be undone there. */
export interface CheckInCash {
	paymentId: number
	amount: number
	/** How much of it is for required fees, which the player owes again once it is undone. */
	requiredAmount: number
	fees: string[]
}

export interface CheckInPlayer {
	playerId: number
	playerName: string
	/** Null for a player on the tee sheet who isn't registered here, so has no fees to record. */
	slotId: number | null
	fees: CheckInFee[]
	cash: CheckInCash[]
}

export interface CheckInGroup {
	key: string
	/** "7:45 AM", with the hole for a shotgun; null when the group has no start yet. */
	start: string | null
	courseName: string | null
	/** False for registered players who aren't on the imported tee sheet. */
	onTeeSheet: boolean
	players: CheckInPlayer[]
}

export interface EventCheckIn extends CheckInEvent {
	rounds: { id: number; roundNumber: number; roundDate: string }[]
	/** The round whose tee sheet is shown; null when no tee sheet has been imported. */
	roundId: number | null
	groups: CheckInGroup[]
}

/** Cash a starter took from one player. */
export interface RecordCashInput {
	eventFeeIds: number[]
	/** The total the starter was shown, in dollars; refused if the fees no longer come to it. */
	amount: number
}
