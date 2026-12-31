import { z } from "zod"

import { searchTerm, toPage } from "../common"
import type { ReportsService } from "../reports"

import { id, listInput, pagingOf, READ, tool, type McpTool } from "./mcp-tool"

const eventInput = z.object({ eventId: id })
const pagedInput = z.object({ eventId: id, ...listInput })

/** Whether the value, or any value inside it, contains the term. Field names don't count. */
function matches(value: unknown, term: string): boolean {
	if (typeof value === "object" && value !== null) {
		return Object.values(value).some((v) => matches(v, term))
	}
	return (
		(typeof value === "string" || typeof value === "number") &&
		String(value).toLowerCase().includes(term)
	)
}

/** One page of a report's rows, only those with a value matching the search. */
function pageOf<T extends object>(
	rows: T[],
	{ search, ...paging }: { search?: string; page: number; pageSize: number },
) {
	const { offset, pageSize, page } = pagingOf(paging)
	const term = searchTerm(search)?.toLowerCase()
	const found = term ? rows.filter((row) => matches(row, term)) : rows
	return toPage(found.slice(offset, offset + pageSize), found.length, { page, pageSize, offset })
}

/**
 * The admin's reports, to read. The results and points reports are get_event_results and
 * get_event_points, with the closeout tools.
 */
export function reportTools(reports: ReportsService): McpTool[] {
	return [
		tool({
			name: "get_season_payments",
			title: "Season payments",
			description:
				"A season's confirmed payments added up, for the season and for each event (season sign-up is an event too): how many online (Stripe) payments, the amount paid, the transaction fees charged to payers, refunds sent, and how many payments were made another way, such as cash (waived payments are left out). amounts maps each amount, in dollars, to how many online payments were made of it: enough to work out payment sizes or what any card fee formula would cost, exactly, without reading each payment. From 2026 on, amounts leave out the transaction fee; before 2026 they include it. Start here for questions about payments across events, then use get_event_payments or get_event_finances for one event's detail.",
			roles: ["event-admin"],
			annotations: READ,
			inputSchema: z.object({ season: z.number().int().min(2000).max(2100) }),
			run: ({ season }) => reports.getSeasonPayments(season),
		}),

		tool({
			name: "get_event_payments",
			title: "Event payments",
			description:
				"An event's payment report (paged): each confirmed payment with who paid, its Stripe payment ID (or how it was paid, such as Cash), dates, amount, transaction fee, the fees it covers by player, and its refunds. amountRefunded counts only refunds sent to Stripe. search matches any of it, such as a name or a payment ID.",
			roles: ["event-admin"],
			annotations: READ,
			inputSchema: pagedInput,
			run: async ({ eventId, ...args }) => pageOf(await reports.getPaymentReport(eventId), args),
		}),

		tool({
			name: "get_event_finances",
			title: "Event finances",
			description:
				"An event's finance report: money collected by fee and by how it was paid, refunds, payouts, pass-through fees (greens and cart) owed to the course, Stripe fees, and the balance. Tell the user about any warnings: they are money the report can't place. entries lists what is behind each line; it is long, so ask for it only when needed.",
			roles: ["event-admin"],
			annotations: READ,
			inputSchema: z.object({
				eventId: id,
				entries: z.boolean().default(false).describe("Include the entries behind each line"),
			}),
			run: async ({ eventId, entries }) => {
				const report = await reports.getFinanceReport(eventId)
				if (entries) return report
				return {
					...report,
					sections: report.sections.map((s) => ({
						...s,
						lines: s.lines.map(({ label, amount, isTotal }) => ({ label, amount, isTotal })),
					})),
				}
			},
		}),

		tool({
			name: "get_event_report",
			title: "Event report",
			description:
				"An event's event report (paged): each registered player's team, session, course, start, GHIN, age, tee, email, who signed them up and when, and the amount paid for each of the event's fees. search matches any of it.",
			roles: ["event-admin"],
			annotations: READ,
			inputSchema: pagedInput,
			run: async ({ eventId, ...args }) => pageOf(await reports.getEventReport(eventId), args),
		}),

		tool({
			name: "get_membership_report",
			title: "Membership report",
			description:
				"The membership report of a season sign-up event, not any other event (paged): each member's GHIN, age, tee, email, who signed them up and when, whether they are New or Returning from last season, notes, and the amount paid for each fee. search matches any of it.",
			roles: ["club-admin"],
			annotations: READ,
			inputSchema: pagedInput,
			run: async ({ eventId, ...args }) =>
				pageOf(await reports.getMembershipEventReport(eventId), args),
		}),

		tool({
			name: "get_event_skins",
			title: "Event skins",
			description: "An event's skins report: each winner's skins and the total they won.",
			roles: ["event-admin"],
			annotations: READ,
			inputSchema: eventInput,
			run: ({ eventId }) => reports.getSkinsReport(eventId),
		}),

		tool({
			name: "get_event_change_log",
			title: "Event change log",
			description:
				"An event's registration changes, newest first (paged): players added, dropped, moved, or replaced, refunds, and other changes, with who made each and whether as an admin. search matches any of it, such as a player's name.",
			roles: ["event-admin"],
			annotations: READ,
			inputSchema: pagedInput,
			run: async ({ eventId, ...args }) => pageOf(await reports.getChangeLogReport(eventId), args),
		}),

		tool({
			name: "get_event_notes",
			title: "Event notes",
			description:
				"An event's registrations that have notes (player requests), newest first, with who signed up.",
			roles: ["event-admin"],
			annotations: READ,
			inputSchema: eventInput,
			run: ({ eventId }) => reports.getNotesReport(eventId),
		}),
	]
}
