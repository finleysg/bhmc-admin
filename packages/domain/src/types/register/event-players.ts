import type { RegistrationStatusValue } from "./choices"
import type { DirectPaymentMethod } from "./direct-payment"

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
	/** Not paid, and not owed: the club covers it. */
	isWaived: boolean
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

/** A fee in a preview: whose it is, what it is, and its amount in dollars. */
export interface PlannedFee {
	feeId: number
	player: string
	feeTypeName: string
	amount: number
}

/** What a drop would do. */
export interface DropPlayersPlan {
	registrationId: number
	players: string[]
	/** The dropped slots open up ("available") or go away ("removed", events without slots to choose). */
	slotsBecome: "available" | "removed"
	/** Dropping from the season registration ends the players' membership. */
	endsMembership: boolean
	refunds: PlannedFee[]
	refundTotal: number
	/** Paid fees on the dropped players that won't be refunded: not chosen, $0, or paid outside Stripe (settle those directly). */
	notRefunded: PlannedFee[]
	/** Unpaid fees deleted with the open payment request, or taken off what was to be settled later. */
	withdrawn: PlannedFee[]
}

/** What a move would do. */
export interface MovePlayersPlan {
	players: string[]
	from: string
	to: string
	/** Moving to another course puts the players in a new group there. */
	newGroup: boolean
}

/** What a replace would do. */
export interface ReplacePlayerPlan {
	slotId: number
	from: string
	to: string
	greenFeeDifference: number | null
}

/** What a swap would do: each player's start before and after. */
export interface SwapPlayersPlan {
	playerA: { name: string; from: string; to: string }
	playerB: { name: string; from: string; to: string }
}

/**
 * How the fees of players an admin adds are settled:
 * - `request`: not paid; a payment request is emailed and the slots are held until it is paid
 * - `paid`: already paid outside the site
 * - `later`: not paid; the slots are reserved and the fees are owed, to be paid at the event, say
 * - `waived`: not paid; the club covers them
 */
export const AddPlayersPayments = ["request", "paid", "later", "waived"] as const
export type AddPlayersPayment = (typeof AddPlayersPayments)[number]

/** Players an admin adds to an event as one new group. */
export interface AddPlayersInput {
	/** Each player with the event fees they pay; required fees are added if left out. */
	players: { playerId: number; feeIds: number[] }[]
	/** The start, for events where players choose one. */
	start?: { holeId: number; startingOrder: number }
	sessionId?: number | null
	/** One choice for every player added. */
	payment: AddPlayersPayment
	/** How the fees were paid; required when they are `paid`. */
	paidBy?: DirectPaymentMethod
	/** How long the slots are held for a payment request, in hours. */
	expiresHours: number
	notes: string | null
}

export interface AddPlayersResult {
	registrationId: number
	paymentId: number
}

/** What an add would do. */
export interface AddPlayersPlan {
	players: { name: string; fees: { feeTypeName: string; amount: number }[] }[]
	/** The player whose account the group is registered under (they get the payment link). */
	registeredTo: string
	start: string | null
	/** "held" for payment (Awaiting payment or Pending) when payment is requested, else "reserved". */
	slotsBecome: "held" | "reserved"
	/** What is still owed: with the online transaction fee when requested; 0 when paid or waived. */
	amountDue: number
	/** Adding to the season registration makes the players members, once a requested payment is paid. */
	becomeMembers: boolean
	/** The event's fees, for choosing optional ones by id. */
	eventFees: { id: number; feeTypeName: string; amount: number; isRequired: boolean }[]
}
