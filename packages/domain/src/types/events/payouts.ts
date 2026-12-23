import type { PayoutStatusValue } from "./choices"

/** How a payout reaches the player: pro shop credit, or cash in an envelope (skins). */
export type PayoutMethod = "Credit" | "Cash"

/** One event's payouts of one kind: the total, and the status furthest from settled. */
export interface PayoutTotal {
	status: PayoutStatusValue
	total: number
}

/** An event with payouts, for the payouts list. Null when the event has none of that kind. */
export interface EventPayoutTotals {
	eventId: number
	eventName: string
	startDate: string
	credit: PayoutTotal | null
	cash: PayoutTotal | null
}

export interface PlayerPayout {
	playerId: number
	playerName: string
	amount: number
	status: PayoutStatusValue
}

export interface PayoutGroup extends PayoutTotal {
	method: PayoutMethod
	/** Confirmed and not yet posted or delivered: what marking them would settle. */
	readyTotal: number
	/** Who last marked them posted or delivered, and when (ISO); null if not marked here. */
	settled: { by: string; at: string } | null
	/** Reminders are off until this date (YYYY-MM-DD); null when they aren't put off. */
	remindOn: string | null
	players: PlayerPayout[]
}

/** An event's payouts, each player's winnings of a kind added together. */
export interface EventPayouts {
	eventId: number
	eventName: string
	startDate: string
	groups: PayoutGroup[]
	/** Money that looks wrong, to check before paying anyone (see CloseoutStep.warnings). */
	warnings: string[]
}
