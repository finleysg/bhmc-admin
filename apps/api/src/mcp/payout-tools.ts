import { z } from "zod"

import type { PayoutsService } from "../payouts"

import { apply, APPLY_NOTE, id, READ, tool, WRITE, type McpTool } from "./mcp-tool"

/** Payouts after closeout: where each event stands, and marking them posted or delivered. */
export function payoutTools(payouts: PayoutsService): McpTool[] {
	return [
		tool({
			name: "list_payouts",
			title: "Season payouts",
			description:
				"A season's events with payouts, newest first: the total and status of each event's credit payouts (pro shop credit) and cash payouts (skins). Pending means the event isn't closed; Confirmed means it is owed; Posted (credit) and Delivered (cash) are final.",
			roles: ["payouts", "event-admin"],
			annotations: READ,
			inputSchema: z.object({ season: z.number().int().min(2000).max(2100) }),
			run: ({ season }) => payouts.forSeason(season),
		}),

		tool({
			name: "get_event_payouts",
			title: "Event payouts",
			description:
				"One event's credit and cash payouts: each player's total and status, who marked them posted or delivered and when, and warnings about money that looks wrong. Tell the user about any warnings.",
			roles: ["payouts", "event-admin"],
			annotations: READ,
			inputSchema: z.object({ eventId: id }),
			run: ({ eventId }) => payouts.forEvent(eventId),
		}),

		tool({
			name: "settle_event_payouts",
			title: "Mark payouts posted or delivered",
			description:
				"Marks an event's Confirmed payouts final: Credit becomes Posted (the pro shop entered it in their system), Cash becomes Delivered (the envelopes are at the pro shop). It emails every player paid (unless a superuser says not to) and can't be undone here: only a superuser can reverse it, in the admin. Do it only when the user says it has been done. The dry run shows what would be marked, with any warnings." +
				APPLY_NOTE,
			roles: ["payouts", "event-admin"],
			annotations: WRITE,
			inputSchema: z.object({
				eventId: id,
				method: z.enum(["Credit", "Cash"]),
				emailPlayers: z
					.boolean()
					.default(true)
					.describe("False skips the players' emails, for old payouts. Superusers only."),
				apply,
			}),
			run: async ({ eventId, method, emailPlayers, apply }, ctx) => {
				if (apply) {
					return payouts.settle(
						eventId,
						{ method, notify: emailPlayers },
						ctx.audit,
						ctx.user.isSuperuser,
					)
				}
				const { groups, warnings } = await payouts.forEvent(eventId)
				const group = groups.find((g) => g.method === method)
				return {
					dryRun: true,
					wouldEmailPlayers: emailPlayers,
					status: group?.status ?? "None",
					wouldMark: group?.readyTotal ?? 0,
					players: group?.players.filter((p) => p.status === "Confirmed") ?? [],
					warnings,
				}
			},
		}),

		tool({
			name: "snooze_payout_reminder",
			title: "Put off a payout reminder",
			description:
				"Puts off the daily reminder emails about an event's credit or cash payouts for a number of days, for everyone who gets them. The payouts stay Confirmed." +
				APPLY_NOTE,
			roles: ["payouts", "event-admin"],
			annotations: WRITE,
			inputSchema: z.object({
				eventId: id,
				method: z.enum(["Credit", "Cash"]),
				days: z.number().int().min(1).max(60),
				apply,
			}),
			run: async ({ eventId, method, days, apply }, ctx) => {
				if (apply) return payouts.snooze(eventId, { method, days }, ctx.audit)
				const { groups } = await payouts.forEvent(eventId)
				const group = groups.find((g) => g.method === method)
				return {
					dryRun: true,
					wouldPutOffDays: days,
					owed: group?.readyTotal ?? 0,
					remindersOffUntil: group?.remindOn ?? null,
				}
			},
		}),
	]
}
