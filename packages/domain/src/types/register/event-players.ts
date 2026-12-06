import type { RegistrationStatusValue } from "./choices"

/** One player on an event's player list: a Reserved slot with a player. */
export interface EventPlayerRow {
	slotId: number
	registrationId: number
	playerId: number
	playerName: string
	ghin: string | null
	courseName: string | null
	/** The start, e.g. "8B" or "8:10 AM"; null when players don't choose a start. */
	start: string | null
	signedUpBy: string | null
	/** The total of the player's paid fees, in dollars. */
	paid: number
}

export interface EventGroupFee {
	id: number
	feeTypeName: string
	amount: number
	isPaid: boolean
	paymentId: number
	/** Paid through Stripe, so it can be refunded from here. Other paid fees are settled directly. */
	refundable: boolean
}

export interface EventGroupSlot {
	id: number
	status: RegistrationStatusValue
	playerId: number | null
	playerName: string | null
	fees: EventGroupFee[]
}

/** A registration (group) of an event, as player management shows it. */
export interface EventGroup {
	id: number
	eventId: number
	courseId: number | null
	courseName: string | null
	/** The group's start, e.g. "8B"; null when players don't choose a start. */
	start: string | null
	signedUpBy: string | null
	createdDate: string
	notes: string | null
	slots: EventGroupSlot[]
}

/** Drop players from their group, refunding the given fees (paid through Stripe) first. */
export interface DropPlayersInput {
	slotIds: number[]
	refundFeeIds: number[]
}

export interface DropPlayersResult {
	droppedCount: number
	refunds: { paymentId: number; amount: number }[]
}

/** Move players of one group to the open slots of another start. */
export interface MovePlayersInput {
	slotIds: number[]
	holeId: number
	startingOrder: number
}

export interface MovePlayersResult {
	movedCount: number
	/** The group the players are in now (a new one when they changed course). */
	registrationId: number
}

/** Put another player in a slot, in place of the player there. */
export interface ReplacePlayerInput {
	slotId: number
	playerId: number
}

export interface ReplacePlayerResult {
	slotId: number
	/** The replacement's greens fee less the original player's; informational only. */
	greenFeeDifference: number | null
}

/** Swap the players of two slots in different groups; their fees go with them. */
export interface SwapPlayersInput {
	slotAId: number
	slotBId: number
}

export interface SwapPlayersResult {
	playerAName: string
	playerBName: string
}

export interface UpdateGroupNotesInput {
	notes: string | null
}
