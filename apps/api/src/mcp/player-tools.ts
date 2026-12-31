import { AddPlayersPayments, DirectPaymentMethods } from "@repo/domain/types"
import { z } from "zod"

import { searchTerm } from "../common"
import { eventSlotsTag, EVENTS_TAG, type PublicSiteService } from "../public-site"
import type { EventPlayerService } from "../registration"
import { slotIdsSchema } from "../registration/players/event-players.schemas"

import {
	apply,
	APPLY_NOTE,
	id,
	listInput,
	pagingOf,
	READ,
	tool,
	WRITE,
	type McpTool,
	type ToolContext,
} from "./mcp-tool"

export interface PlayerToolServices {
	eventPlayers: EventPlayerService
	publicSite: PublicSiteService
}

const slotIds = slotIdsSchema.describe("Slot ids from get_event_group (one per player, each once)")
const start = {
	holeId: id.describe("The start's hole id, from list_open_spots"),
	startingOrder: z.number().int().nonnegative().describe("The start's order, from list_open_spots"),
}

/**
 * Event player management (admin modernization slice 8): an event's players and groups, and
 * dropping, moving, replacing, and swapping players. Each change is a dry run first, with the
 * same checks the change makes.
 */
export function playerTools({ eventPlayers, publicSite }: PlayerToolServices): McpTool[] {
	const admin = (ctx: ToolContext) => ({ kind: "admin" as const, audit: ctx.audit })
	const changed = (eventId: number) =>
		void publicSite.revalidate([EVENTS_TAG, eventSlotsTag(eventId)])

	return [
		tool({
			name: "list_event_players",
			title: "Event players",
			description:
				"An event's registered players by name (paged), each with their group (registrationId), slot, course and start, who signed them up, and what they have paid. search matches a name, email, or GHIN.",
			roles: ["event-admin"],
			annotations: READ,
			inputSchema: z.object({ eventId: id, ...listInput }),
			run: ({ eventId, search, ...paging }) =>
				eventPlayers.list(eventId, searchTerm(search), pagingOf(paging)),
		}),

		tool({
			name: "get_event_group",
			title: "Event group",
			description:
				"One group (registration) of an event: its course and start, notes, and each slot with its player and fees. A fee marked refundable was paid through Stripe and can be refunded when its player is dropped; other paid fees are settled directly.",
			roles: ["event-admin"],
			annotations: READ,
			inputSchema: z.object({ eventId: id, registrationId: id }),
			run: ({ eventId, registrationId }) => eventPlayers.group(eventId, registrationId),
		}),

		tool({
			name: "list_open_spots",
			title: "Open spots",
			description:
				"The starts on one of the event's courses with room for a number of players, each with its hole id and starting order, for move_players.",
			roles: ["event-admin"],
			annotations: READ,
			inputSchema: z.object({
				eventId: id,
				courseId: id,
				players: z.number().int().min(1).max(8),
			}),
			run: ({ eventId, courseId, players }) => eventPlayers.openSpots(eventId, courseId, players),
		}),

		tool({
			name: "add_event_players",
			title: "Add players",
			description:
				"Adds players (playerIds from find_players) to an event as a new group, signed up by the operator and registered to the first player with an account. Required fees are always charged; give optional fees by id (the dry run lists the event's fees and each player's charges). Where players choose a start, give one with room (from list_open_spots). payment applies to every player added. request: the registered player's email has a payment link and the spots are held for expiresHours. The others reserve the spots: paid (already paid outside the site; say how in paidBy), later (owed, to be paid at the event; check-in shows it), waived (the club covers the fees). Each player is emailed." +
				APPLY_NOTE,
			roles: ["event-admin"],
			annotations: WRITE,
			inputSchema: z.object({
				eventId: id,
				players: z
					.array(
						z.object({
							playerId: id.describe("From find_players"),
							feeIds: z.array(id).default([]).describe("Optional event fees to charge"),
						}),
					)
					.min(1)
					.refine(
						(v) => new Set(v.map((p) => p.playerId)).size === v.length,
						"Each player may be added once",
					),
				start: z.object(start).optional().describe("Required where players choose a start"),
				payment: z.enum(AddPlayersPayments).describe("How the fees are settled"),
				paidBy: z.enum(DirectPaymentMethods).optional().describe("Required when payment is paid"),
				expiresHours: z.number().int().min(1).max(336).default(24),
				notes: z.string().nullable().default(null),
				apply,
			}),
			run: async ({ eventId, apply, notes, ...rest }, ctx) => {
				const input = { ...rest, notes: notes?.trim() ? notes.trim() : null }
				if (!apply) return { dryRun: true, ...(await eventPlayers.planAdd(eventId, input)) }
				const signedUpBy = `${ctx.user.firstName} ${ctx.user.lastName}`.trim() || "Admin"
				const result = await eventPlayers.add(eventId, input, { audit: ctx.audit, signedUpBy })
				changed(eventId)
				return result
			},
		}),

		tool({
			name: "drop_players",
			title: "Drop players",
			description:
				"Drops players from their group. refundFeeIds are refunded through Stripe first (refundable fees on the dropped players, from get_event_group); if a refund fails nobody is dropped. Fees paid outside Stripe are not refunded here. Where players choose slots the slots open up; otherwise they are removed. Dropping from the season registration ends membership. A player whose payment request is still open can be dropped too: their unpaid fees come off the request (listed as withdrawn). When the player asked to pay is dropped, the first one left with an account is emailed the request instead. The dry run lists the refunds and the paid fees that won't be refunded." +
				APPLY_NOTE,
			roles: ["event-admin"],
			annotations: WRITE,
			inputSchema: z.object({
				eventId: id,
				registrationId: id,
				slotIds,
				refundFeeIds: z.array(id).default([]).describe("Fees to refund through Stripe"),
				apply,
			}),
			run: async ({ eventId, registrationId, apply, ...input }, ctx) => {
				if (!apply) {
					return { dryRun: true, ...(await eventPlayers.planDrop(eventId, registrationId, input)) }
				}
				const result = await eventPlayers.drop(eventId, registrationId, input, admin(ctx))
				changed(eventId)
				return result
			},
		}),

		tool({
			name: "move_players",
			title: "Move players",
			description:
				"Moves players of a group to another start with room for them (events where players choose a start); their fees go with them. Moving to another course puts them in a new group there. The players are emailed." +
				APPLY_NOTE,
			roles: ["event-admin"],
			annotations: WRITE,
			inputSchema: z.object({ eventId: id, registrationId: id, slotIds, ...start, apply }),
			run: async ({ eventId, registrationId, apply, ...input }, ctx) => {
				if (!apply) {
					return { dryRun: true, ...(await eventPlayers.planMove(eventId, registrationId, input)) }
				}
				const result = await eventPlayers.move(eventId, registrationId, input, admin(ctx))
				changed(eventId)
				return result
			},
		}),

		tool({
			name: "replace_player",
			title: "Replace a player",
			description:
				"Puts another player (playerId from find_players), not registered for the event, in a slot of a group in place of the player there. The slot's fees stay with it. The difference in greens fee is reported, not charged. The new player is emailed." +
				APPLY_NOTE,
			roles: ["event-admin"],
			annotations: WRITE,
			inputSchema: z.object({
				eventId: id,
				registrationId: id,
				slotId: id,
				playerId: id.describe("The replacement, from find_players"),
				apply,
			}),
			run: async ({ eventId, registrationId, apply, ...input }, ctx) => {
				if (!apply) {
					return {
						dryRun: true,
						...(await eventPlayers.planReplace(eventId, registrationId, input)),
					}
				}
				const result = await eventPlayers.replace(eventId, registrationId, input, admin(ctx))
				changed(eventId)
				return result
			},
		}),

		tool({
			name: "swap_players",
			title: "Swap two players",
			description:
				"Swaps the players of two slots in different groups of an event; their fees go with them. Both players are emailed their new start." +
				APPLY_NOTE,
			roles: ["event-admin"],
			annotations: WRITE,
			inputSchema: z.object({ eventId: id, slotAId: id, slotBId: id, apply }),
			run: async ({ eventId, apply, ...input }, ctx) => {
				if (!apply) return { dryRun: true, ...(await eventPlayers.planSwap(eventId, input)) }
				const result = await eventPlayers.swap(eventId, input, ctx.audit)
				changed(eventId)
				return result
			},
		}),

		tool({
			name: "set_group_notes",
			title: "Set a group's notes",
			description:
				"Sets a group's notes (special requests and the like); null clears them." + APPLY_NOTE,
			roles: ["event-admin"],
			annotations: WRITE,
			inputSchema: z.object({
				eventId: id,
				registrationId: id,
				notes: z.string().nullable(),
				apply,
			}),
			run: async ({ eventId, registrationId, notes, apply }, ctx) => {
				const after = notes?.trim() ? notes.trim() : null
				if (!apply) {
					const group = await eventPlayers.group(eventId, registrationId)
					return { dryRun: true, registrationId, before: group.notes, after }
				}
				await eventPlayers.updateNotes(eventId, registrationId, after, ctx.audit)
				return { registrationId, notes: after }
			},
		}),
	]
}
