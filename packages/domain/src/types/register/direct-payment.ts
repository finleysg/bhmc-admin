/** How a direct payment was made. */
export const DirectPaymentMethods = ["Cash", "Check", "Venmo", "Other"] as const
export type DirectPaymentMethod = (typeof DirectPaymentMethods)[number]

/**
 * Money paid directly to the club or one of its people for an event, outside registration: cash, a
 * check, a Venmo to someone's own account. For unusual situations. It documents the money only: no
 * registration changes and no fee is marked paid, and it isn't tied to
 * particular fees or players.
 */
export interface DirectPayment {
	id: number
	eventId: number
	method: DirectPaymentMethod
	amount: number
	/** Who paid it, as written down: it may cover several players, or come from someone else. */
	paidBy: string
	/** What it was for, and who has the money. */
	note: string
	recordedBy: string
	recordedAt: string
	/** Set when the entry was a mistake; it then counts for nothing. */
	voided: { by: string; at: string; reason: string } | null
}

export interface EventDirectPayments {
	eventId: number
	/** The total of the entries that aren't voided. */
	total: number
	/** Newest first, voided ones included. */
	entries: DirectPayment[]
}

export interface CreateDirectPayment {
	method: DirectPaymentMethod
	amount: number
	paidBy: string
	note: string
}
