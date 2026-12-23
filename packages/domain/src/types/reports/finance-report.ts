/** One entry behind a line of the finance report: a fee, a payment, a refund, or a payout. */
export interface FinanceReportEntry {
	date: string
	name: string
	description: string
	/** The payment or refund code, when there is one. */
	reference: string
	amount: number
}

/**
 * A line of the finance report. A line with `entries` is their sum; a line without them adds up
 * lines shown elsewhere in the report.
 */
export interface FinanceReportLine {
	label: string
	amount: number
	entries?: FinanceReportEntry[]
	/** The section's total. */
	isTotal?: boolean
}

export interface FinanceReportSection {
	title: string
	lines: FinanceReportLine[]
}

export interface FinanceReport {
	eventId: number
	sections: FinanceReportSection[]
	/** What needs a person to look at it: money the report can't place. */
	warnings: string[]
}
