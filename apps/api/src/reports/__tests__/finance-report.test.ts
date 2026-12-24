import type { FinanceReport } from "@repo/domain/types"

import { buildFinanceReport, type FinanceData } from "../finance-report"

type Payment = FinanceData["payments"][number]
type Fee = FinanceData["fees"][number]

const pay = (id: number, amount: number, transactionFee = 0, code = `pi_${id}`): Payment => ({
	id,
	code,
	date: "2026-05-06 9:00 AM",
	userName: `Payer ${id}`,
	amount,
	transactionFee,
})
const fee = (paymentId: number, feeTypeName: string, amount: number, isPaid = true): Fee => ({
	paymentId,
	feeTypeName,
	playerName: `Player ${paymentId}`,
	amount,
	isPaid,
})
const refund = (paymentId: number, amount: number, code = `re_${paymentId}`) => ({
	paymentId,
	code,
	date: "2026-05-07 9:00 AM",
	notes: "",
	amount,
})
const payout = (type: string | null, amount: number) => ({
	playerName: "Winner",
	tournamentName: "Skins",
	date: "",
	type,
	status: "Confirmed",
	amount,
})

const build = (data: Partial<FinanceData>) =>
	buildFinanceReport(1, { payments: [], fees: [], refunds: [], direct: [], payouts: [], ...data })

/** A line's amount by section and label; undefined when there is no such line. */
const amount = (report: FinanceReport, section: string, label: string) =>
	report.sections.find((s) => s.title === section)!.lines.find((l) => l.label === label)?.amount

const PASS = "Pass-through fees (after refunds)"

function expectDetailSumsToLines(report: FinanceReport) {
	for (const { lines } of report.sections) {
		for (const line of lines) {
			if (!line.entries) continue
			expect(line.entries.reduce((sum, e) => sum + e.amount, 0)).toBeCloseTo(line.amount, 2)
		}
	}
}

describe("buildFinanceReport", () => {
	test("an event with no money is all zeros, without warnings", () => {
		const report = build({})
		expect(report.sections.flatMap((s) => s.lines).every((l) => l.amount === 0)).toBe(true)
		expect(report.warnings).toEqual([])
	})

	test("the balance is collections less payouts, Stripe fees and pass-through", () => {
		const report = build({
			payments: [pay(1, 60, 2.04)],
			fees: [fee(1, "Event Fee", 20), fee(1, "Greens Fee", 30), fee(1, "Cart Fee", 10)],
			payouts: [payout("Credit", 5), payout("Cash", 3)],
		})
		expect(amount(report, "Collected", "Total collected")).toBe(62.04)
		expect(amount(report, PASS, "Total pass-through fees")).toBe(40)
		expect(amount(report, "Payouts", "Total payouts")).toBe(8)
		expect(amount(report, "Balance", "Stripe fees")).toBe(-2.04)
		expect(amount(report, "Balance", "Balance")).toBe(12)
		expectDetailSumsToLines(report)
	})

	test("separates cash and other payments from online ones", () => {
		const report = build({
			payments: [pay(1, 20, 0.88), pay(2, 10, 0, " cash "), pay(3, 5, 0, "Venmo")],
			fees: [fee(1, "Event Fee", 20), fee(2, "Skins", 10), fee(3, "Skins", 5)],
		})
		expect(amount(report, "How it was paid", "Online (Stripe)")).toBe(20.88)
		expect(amount(report, "How it was paid", "Cash")).toBe(10)
		expect(amount(report, "How it was paid", "Other (check, Venmo, ...)")).toBe(5)
		expect(amount(report, "How it was paid", "Total collected")).toBe(
			amount(report, "Collected", "Total collected"),
		)
	})

	test("direct payments count as collected on their own line, by how they were paid", () => {
		const direct = (method: string, amount: number) => ({
			date: "",
			name: "Payer",
			method,
			note: "Two entries and skins",
			amount,
		})
		const report = build({ direct: [direct("Cash", 880), direct("Venmo", 24), direct("Check", 5)] })
		expect(amount(report, "Collected", "Direct payments")).toBe(909)
		expect(amount(report, "How it was paid", "Cash")).toBe(880)
		expect(amount(report, "How it was paid", "Other (check, Venmo, ...)")).toBe(29)
		expect(amount(report, "Balance", "Balance")).toBe(909)
		expect(report.warnings).toEqual([expect.stringContaining("$909.00 of direct payments")])
		expectDetailSumsToLines(report)
	})

	test("a waived payment's unpaid fees were never collected", () => {
		const report = build({
			payments: [pay(1, 0, 0, "Waived")],
			fees: [fee(1, "Event Fee", 20, false)],
		})
		expect(amount(report, "Collected", "Total collected")).toBe(0)
		expect(report.warnings).toEqual([])
	})

	test("a refund made here is matched to the fees it marked unpaid", () => {
		const report = build({
			payments: [pay(1, 50, 1.75)],
			fees: [fee(1, "Event Fee", 20), fee(1, "Greens Fee", 30, false)],
			refunds: [refund(1, 30)],
		})
		expect(amount(report, "Collected", "Greens Fee")).toBe(30)
		expect(amount(report, "Refunds", "Greens Fee")).toBe(30)
		expect(amount(report, PASS, "Greens Fee")).toBe(0)
		expect(amount(report, "Balance", "Balance")).toBe(20)
		expect(report.warnings).toEqual([])
		expectDetailSumsToLines(report)
	})

	test("a dashboard refund of a whole payment covers all its fees and the Stripe fee", () => {
		const report = build({
			payments: [pay(1, 50, 1.75)],
			fees: [fee(1, "Event Fee", 20), fee(1, "Greens Fee", 30)],
			refunds: [refund(1, 51.75)],
		})
		expect(amount(report, "Refunds", "Event Fee")).toBe(20)
		expect(amount(report, "Refunds", "Stripe fees returned to players")).toBe(1.75)
		expect(amount(report, PASS, "Total pass-through fees")).toBe(0)
		// Stripe keeps its fee, so the club is out that much.
		expect(amount(report, "Balance", "Balance")).toBe(-1.75)
		expect(report.warnings).toEqual([])
		expectDetailSumsToLines(report)
	})

	test("a partial dashboard refund counts, and is reported as not matched to a fee", () => {
		const report = build({
			payments: [pay(1, 50, 1.75)],
			fees: [fee(1, "Event Fee", 20), fee(1, "Greens Fee", 30)],
			refunds: [refund(1, 12)],
		})
		expect(amount(report, "Refunds", "Not matched to a fee")).toBe(12)
		expect(amount(report, "Balance", "Balance")).toBe(8)
		expect(report.warnings).toEqual([expect.stringContaining("$12.00")])
	})

	test("a refund never sent to Stripe is not counted, with a warning", () => {
		const report = build({
			payments: [pay(1, 15, 0.74)],
			fees: [fee(1, "Event Fee", 15)],
			refunds: [refund(1, 15, "pending-abc")],
		})
		expect(amount(report, "Refunds", "Total refunds")).toBe(0)
		expect(report.warnings).toEqual([expect.stringContaining("without a Stripe refund ID")])
	})

	test("fees marked unpaid without a refund still count as collected, with a warning", () => {
		const report = build({
			payments: [pay(1, 20, 0.88)],
			fees: [fee(1, "Event Fee", 20, false)],
		})
		expect(amount(report, "Collected", "Event Fee")).toBe(20)
		expect(report.warnings).toEqual([expect.stringContaining("marked unpaid")])
	})

	test("a payment that differs from its fees counts what was paid", () => {
		const report = build({
			payments: [pay(1, 114, 3.61)],
			fees: [fee(1, "Event Fee", 104)],
			refunds: [refund(1, 10.6)],
		})
		expect(amount(report, "Collected", "Total collected")).toBe(117.61)
		expect(amount(report, "Refunds", "Total refunds")).toBe(10.6)
		expect(report.warnings).toHaveLength(2)
		expectDetailSumsToLines(report)
	})

	test("payouts without a type count, with a warning", () => {
		const report = build({ payouts: [payout("Credit", 100), payout(null, 25)] })
		expect(amount(report, "Payouts", "No payout type")).toBe(25)
		expect(amount(report, "Payouts", "Total payouts")).toBe(125)
		expect(report.warnings).toEqual([expect.stringContaining("neither credit nor cash")])
	})
})
