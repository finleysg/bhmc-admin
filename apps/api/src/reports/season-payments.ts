import { getEventTypeName } from "@repo/domain/functions"

import { isPaymentIntentId, isStripeRefundId } from "../registration/inspector/stripe-check"

interface PaymentTotals {
	/** Confirmed payments made online through Stripe. The other figures count only these. */
	onlinePayments: number
	amountPaid: number
	transactionFees: number
	/** Refunds sent to Stripe. */
	refunds: number
	amountRefunded: number
	/** Payments made another way (cash at check-in, a check, ...), without waived ones. */
	otherPayments: number
	/** How many online payments were made of each amount, by dollars ("15.00"), smallest first. */
	amounts: Record<string, number>
}

interface SeasonEvent {
	eventId: number
	name: string
	eventType: string
	startDate: string
}

export interface SeasonPayments {
	season: number
	totals: PaymentTotals
	events: (SeasonEvent & PaymentTotals)[]
}

/** A row's amounts are the database's decimal strings. */
interface SeasonPayment {
	eventId: number
	code: string
	amount: string
	transactionFee: string
}
type SeasonRefund = Omit<SeasonPayment, "transactionFee">

/** What adding a player or a fee with payment waived records: a confirmed payment of $0. */
const isWaived = (code: string) => /^waived\b/i.test(code.trim())

const toCents = (amount: string) => Math.round(Number(amount) * 100)

function addUp(payments: SeasonPayment[], refunds: SeasonRefund[]): PaymentTotals {
	const online = payments.filter((p) => isPaymentIntentId(p.code))
	// A refund without a Stripe refund ID was never sent, or its outcome is unknown.
	const sent = refunds.filter((r) => isStripeRefundId(r.code))
	const byCents = new Map<number, number>()
	for (const p of online) {
		const cents = toCents(p.amount)
		byCents.set(cents, (byCents.get(cents) ?? 0) + 1)
	}
	return {
		onlinePayments: online.length,
		amountPaid: online.reduce((sum, p) => sum + toCents(p.amount), 0) / 100,
		transactionFees: online.reduce((sum, p) => sum + toCents(p.transactionFee), 0) / 100,
		refunds: sent.length,
		amountRefunded: sent.reduce((sum, r) => sum + toCents(r.amount), 0) / 100,
		otherPayments: payments.filter((p) => !isPaymentIntentId(p.code) && !isWaived(p.code)).length,
		amounts: Object.fromEntries(
			[...byCents]
				.sort(([a], [b]) => a - b)
				.map(([cents, count]) => [(cents / 100).toFixed(2), count]),
		),
	}
}

export function buildSeasonPayments(
	season: number,
	events: SeasonEvent[],
	payments: SeasonPayment[],
	refunds: SeasonRefund[],
): SeasonPayments {
	return {
		season,
		totals: addUp(payments, refunds),
		events: events.map((e) => ({
			...e,
			eventType: getEventTypeName(e.eventType),
			...addUp(
				payments.filter((p) => p.eventId === e.eventId),
				refunds.filter((r) => r.eventId === e.eventId),
			),
		})),
	}
}
