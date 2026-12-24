import { DirectPaymentMethods } from "@repo/domain/types"
import { z } from "zod"

import type { DirectPaymentsService } from "../direct-payments"

import { apply, APPLY_NOTE, id, READ, tool, ToolError, WRITE, type McpTool } from "./mcp-tool"

/** Money paid directly for an event, outside registration, for unusual situations. */
export function directPaymentTools(payments: DirectPaymentsService): McpTool[] {
	return [
		tool({
			name: "get_direct_payments",
			title: "Direct payments",
			description:
				"Money paid directly to the club or one of its people for an event, outside registration (cash, a check, a Venmo): each payment's method, amount, who paid, what it was for, who recorded it, and whether it was voided; and the total. Cash taken at check-in isn't here: it is on the player's registration and in the finance report.",
			roles: ["event-admin"],
			annotations: READ,
			inputSchema: z.object({ eventId: id }),
			run: ({ eventId }) => payments.forEvent(eventId),
		}),

		tool({
			name: "record_direct_payment",
			title: "Record a direct payment",
			description:
				"Documents money paid directly for an event in an unusual situation (cash, a check, a Venmo to someone's own account), for the finance report. It changes no registration and marks no fee paid; to mark a player's fee paid in cash, use check-in or the Registration Inspector in the admin instead, never both." +
				APPLY_NOTE,
			roles: ["event-admin"],
			annotations: WRITE,
			inputSchema: z.object({
				eventId: id,
				method: z.enum(DirectPaymentMethods),
				amount: z.number().positive(),
				paidBy: z.string().describe("Who paid"),
				note: z
					.string()
					.describe("What it was for (whose fees, which ones), and who has the money"),
				apply,
			}),
			run: async ({ eventId, apply, ...values }, ctx) => {
				if (apply) return payments.record(eventId, values, ctx.audit)
				const { total } = await payments.forEvent(eventId)
				return {
					dryRun: true,
					wouldRecord: values,
					totalNow: total,
				}
			},
		}),

		tool({
			name: "void_direct_payment",
			title: "Void a direct payment",
			description:
				"Voids a direct payment recorded by mistake, with a reason. It stays on the list but counts for nothing." +
				APPLY_NOTE,
			roles: ["event-admin"],
			annotations: WRITE,
			inputSchema: z.object({ eventId: id, entryId: id, reason: z.string(), apply }),
			run: async ({ eventId, entryId, reason, apply }, ctx) => {
				if (apply) return payments.void(eventId, entryId, { reason }, ctx.audit)
				const entry = (await payments.forEvent(eventId)).entries.find((e) => e.id === entryId)
				if (!entry) throw new ToolError(`Direct payment ${entryId} not found in event ${eventId}`)
				return { dryRun: true, wouldVoid: entry }
			},
		}),
	]
}
