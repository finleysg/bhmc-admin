import { formatCurrency } from "@repo/domain/functions"
import {
	CourseFeeNames,
	type FinanceReport,
	type FinanceReportEntry,
	type FinanceReportLine,
	type FinanceReportSection,
} from "@repo/domain/types"

import { isPaymentIntentId, isStripeRefundId } from "../registration/inspector/stripe-check"

/** What the report reads for one event. Amounts are dollars; dates are ready to show. */
export interface FinanceData {
	/** Confirmed payments. */
	payments: {
		id: number
		code: string
		date: string
		userName: string
		amount: number
		transactionFee: number
	}[]
	/** The fees of those payments. */
	fees: {
		paymentId: number
		feeTypeName: string
		playerName: string
		amount: number
		isPaid: boolean
	}[]
	/** The refunds of those payments. */
	refunds: { paymentId: number; code: string; date: string; notes: string; amount: number }[]
	/** Money paid directly to the club, recorded outside registration, without voided entries. */
	direct: {
		date: string
		name: string
		method: string
		note: string
		amount: number
	}[]
	/** Results that won money. */
	payouts: {
		playerName: string
		tournamentName: string
		date: string
		type: string | null
		status: string
		amount: number
	}[]
}

const UNMATCHED = "Not matched to a fee"
const FEES_PAID = "Stripe fees paid by players"
const FEES_RETURNED = "Stripe fees returned to players"
const DIRECT = "Direct payments"
const LAST = [DIRECT, FEES_PAID, FEES_RETURNED, UNMATCHED]

const { GREENS: GREENS_FEE, CART: CART_FEE } = CourseFeeNames

const toCents = (dollars: number) => Math.round(dollars * 100)
const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`
const money = (cents: number) => formatCurrency(cents / 100)

/** Entries grouped into named lines, added up in cents. */
class Lines {
	private readonly byLabel = new Map<string, FinanceReportEntry[]>()

	/** Lines named here appear even when they have no entries. */
	constructor(...labels: string[]) {
		for (const label of labels) this.byLabel.set(label, [])
	}

	add(label: string, entry: FinanceReportEntry): void {
		if (toCents(entry.amount) === 0) return
		const entries = this.byLabel.get(label) ?? []
		entries.push(entry)
		this.byLabel.set(label, entries)
	}

	cents(label: string): number {
		return (this.byLabel.get(label) ?? []).reduce((sum, e) => sum + toCents(e.amount), 0)
	}

	total(): number {
		return [...this.byLabel.keys()].reduce((sum, label) => sum + this.cents(label), 0)
	}

	/** In the order first added, with what isn't a fee type last. */
	toLines(): FinanceReportLine[] {
		const last = (label: string) => LAST.indexOf(label)
		return [...this.byLabel]
			.sort(([a], [b]) => last(a) - last(b))
			.map(([label, entries]) => ({
				label,
				amount: this.cents(label) / 100,
				entries,
			}))
	}
}

function methodLabel(code: string): string {
	if (isPaymentIntentId(code)) return "Online (Stripe)"
	return /^cash\b/i.test(code.trim()) ? "Cash" : "Other (check, Venmo, ...)"
}

/**
 * The event's money: what was collected (by fee and by how it was paid), less refunds, payouts,
 * Stripe's fees, and the greens and cart fees owed to the course.
 *
 * Refunds are what was actually refunded, not what the fees say: a refund made in the Stripe
 * dashboard leaves its fees marked paid. A refund is matched to fees when it covers the whole
 * payment, or the fees marked unpaid; what's left over is reported as not matched to a fee.
 */
export function buildFinanceReport(eventId: number, data: FinanceData): FinanceReport {
	const collected = new Lines()
	const methods = new Lines("Online (Stripe)", "Cash", "Other (check, Venmo, ...)")
	const refunded = new Lines()
	const payouts = new Lines("Pro shop credit", "Cash")
	const stripeCost = new Lines("Stripe fees")
	const passThrough = new Lines(GREENS_FEE, CART_FEE)

	let unmatchedCents = 0
	let unmatchedCount = 0
	let unsentCents = 0
	let unsentCount = 0
	let unpaidCents = 0
	let unpaidCount = 0
	let differs = 0

	for (const p of data.payments) {
		const isStripe = isPaymentIntentId(p.code)
		const base = { date: p.date, reference: p.code }
		// Stripe collects a payment whole, so its unpaid fees were collected and then refunded. An
		// unpaid fee outside Stripe (a waived one, say) was never collected.
		const fees = data.fees.filter((f) => f.paymentId === p.id && (isStripe || f.isPaid))
		const feeEntry = (f: (typeof fees)[number], sign: 1 | -1): FinanceReportEntry => ({
			...base,
			name: f.playerName || p.userName,
			description: f.feeTypeName,
			amount: sign * f.amount,
		})
		const addPassThrough = (f: (typeof fees)[number], sign: 1 | -1) => {
			if (f.feeTypeName !== GREENS_FEE && f.feeTypeName !== CART_FEE) return
			passThrough.add(f.feeTypeName, feeEntry(f, sign))
		}

		let paidCents = 0
		for (const f of fees) {
			collected.add(f.feeTypeName, feeEntry(f, 1))
			addPassThrough(f, 1)
			paidCents += toCents(f.amount)
		}
		const stripeFeeCents = isStripe ? toCents(p.transactionFee) : 0
		if (isStripe) {
			// Payments before 2026 include the transaction fee in their amount.
			const difference = toCents(p.amount) - paidCents
			if (difference !== 0 && difference !== stripeFeeCents) {
				differs++
				collected.add(UNMATCHED, {
					...base,
					name: p.userName,
					description: "The payment's amount differs from its fees",
					amount: difference / 100,
				})
				paidCents += difference
			}
			const fee = { ...base, name: p.userName, description: "Stripe fee" }
			collected.add(FEES_PAID, { ...fee, amount: stripeFeeCents / 100 })
			stripeCost.add("Stripe fees", { ...fee, amount: stripeFeeCents / 100 })
		}
		methods.add(methodLabel(p.code), {
			...base,
			name: p.userName,
			description: `Payment ${p.id}`,
			amount: (paidCents + stripeFeeCents) / 100,
		})

		if (!isStripe) continue
		const refunds = data.refunds.filter((r) => r.paymentId === p.id)
		const sent = refunds.filter((r) => isStripeRefundId(r.code))
		for (const r of refunds) {
			if (isStripeRefundId(r.code)) continue
			unsentCount++
			unsentCents += toCents(r.amount)
		}

		const refundCents = sent.reduce((sum, r) => sum + toCents(r.amount), 0)
		const unpaidFees = fees.filter((f) => !f.isPaid)
		const unpaid = unpaidFees.reduce((sum, f) => sum + toCents(f.amount), 0)
		if (unpaid > refundCents) {
			unpaidCount++
			unpaidCents += unpaid - refundCents
		}
		if (refundCents === 0) continue

		const refundOf = {
			date: sent[0].date,
			reference: sent.map((r) => r.code).join(", "),
			name: p.userName,
		}
		let left = refundCents
		const whole = paidCents > 0 && refundCents >= paidCents
		const matched = whole ? fees : unpaid <= refundCents ? unpaidFees : []
		for (const f of matched) {
			refunded.add(f.feeTypeName, { ...feeEntry(f, 1), ...refundOf, name: feeEntry(f, 1).name })
			addPassThrough(f, -1)
			left -= toCents(f.amount)
		}
		if (whole) {
			const stripeFee = Math.min(left, stripeFeeCents)
			refunded.add(FEES_RETURNED, {
				...refundOf,
				description: "Stripe fee",
				amount: stripeFee / 100,
			})
			left -= stripeFee
		}
		if (left > 0) {
			unmatchedCount++
			unmatchedCents += left
			refunded.add(UNMATCHED, {
				...refundOf,
				description:
					sent
						.map((r) => r.notes)
						.filter(Boolean)
						.join(", ") || "Refund",
				amount: left / 100,
			})
		}
	}

	for (const c of data.direct) {
		const entry = {
			date: c.date,
			name: c.name,
			description: c.note,
			reference: c.method,
			amount: c.amount,
		}
		collected.add(DIRECT, entry)
		methods.add(methodLabel(c.method), entry)
	}

	let untypedCount = 0
	for (const p of data.payouts) {
		const known = p.type === "Credit" || p.type === "Cash"
		if (!known) untypedCount++
		payouts.add(
			p.type === "Credit" ? "Pro shop credit" : p.type === "Cash" ? "Cash" : "No payout type",
			{
				date: p.date,
				name: p.playerName,
				description: `${p.tournamentName} (${p.status || "no status"})`,
				reference: "",
				amount: p.amount,
			},
		)
	}

	const warnings: string[] = []
	if (collected.cents(DIRECT) > 0) {
		warnings.push(
			`${money(collected.cents(DIRECT))} of direct payments isn't split by fee. If any of it was for greens or cart fees, pass-through fees are understated.`,
		)
	}
	if (unmatchedCount > 0) {
		warnings.push(
			`Refunds of ${plural(unmatchedCount, "payment")} include ${money(unmatchedCents)} that can't be matched to a fee, usually because they were made in the Stripe dashboard. They reduce the balance, but greens and cart fees may be overstated.`,
		)
	}
	if (unsentCount > 0) {
		warnings.push(
			`${plural(unsentCount, "refund")} (${money(unsentCents)}) recorded without a Stripe refund ID ${unsentCount === 1 ? "is" : "are"} not counted. Check in the Registration Inspector whether Stripe made ${unsentCount === 1 ? "it" : "them"}.`,
		)
	}
	if (unpaidCount > 0) {
		warnings.push(
			`${plural(unpaidCount, "Stripe payment")} ${unpaidCount === 1 ? "has" : "have"} fees marked unpaid (${money(unpaidCents)}) without a matching refund. The money is counted as collected.`,
		)
	}
	if (differs > 0) {
		warnings.push(
			`${plural(differs, "Stripe payment")} ${differs === 1 ? "doesn't" : "don't"} add up to ${differs === 1 ? "its" : "their"} fees. The amount paid is counted.`,
		)
	}
	if (untypedCount > 0) {
		warnings.push(
			`${plural(untypedCount, "payout")} (${money(payouts.cents("No payout type"))}) ${untypedCount === 1 ? "is" : "are"} neither credit nor cash, so ${untypedCount === 1 ? "it doesn't" : "they don't"} appear on the payout pages.`,
		)
	}

	const section = (title: string, lines: Lines, totalLabel: string): FinanceReportSection => ({
		title,
		lines: [...lines.toLines(), { label: totalLabel, amount: lines.total() / 100, isTotal: true }],
	})
	const net = collected.total() - refunded.total()
	const balance = net - payouts.total() - stripeCost.total() - passThrough.total()

	return {
		eventId,
		sections: [
			section("Collected", collected, "Total collected"),
			section("How it was paid", methods, "Total collected"),
			section("Refunds", refunded, "Total refunds"),
			section("Payouts", payouts, "Total payouts"),
			section("Pass-through fees (after refunds)", passThrough, "Total pass-through fees"),
			{
				title: "Balance",
				lines: [
					{ label: "Collected, after refunds", amount: net / 100 },
					{ label: "Payouts", amount: -payouts.total() / 100 || 0 },
					...stripeCost.toLines().map((l) => ({
						...l,
						amount: -l.amount || 0,
						entries: l.entries!.map((e) => ({ ...e, amount: -e.amount })),
					})),
					{ label: "Pass-through fees", amount: -passThrough.total() / 100 || 0 },
					{ label: "Balance", amount: balance / 100, isTotal: true },
				],
			},
		],
		warnings,
	}
}
