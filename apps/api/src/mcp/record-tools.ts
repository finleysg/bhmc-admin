import { z } from "zod"

import type { RecordsService } from "../records"
import type { PlayerService } from "../registration"

import { apply, APPLY_NOTE, id, READ, tool, ToolError, WRITE, type McpTool } from "./mcp-tool"

const season = z.number().int().min(1900).max(2100)
const points = z.number().min(0).max(99.5).describe("Whole or half points")

export interface RecordToolServices {
	records: RecordsService
	players: PlayerService
}

/** Only the fields that were given. */
function given<T extends Record<string, unknown>>(fields: T): Partial<T> {
	return Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as Partial<T>
}

/**
 * Club records (admin modernization slice 9): aces, board members, and Dam Cup results,
 * with a player lookup for the records that name a player. Save tools add a record, or
 * change one when given its id (only the fields given change).
 */
export function recordTools({ records, players }: RecordToolServices): McpTool[] {
	return [
		tool({
			name: "find_players",
			title: "Find players",
			description:
				"Players whose name, GHIN, or email matches (at least 3 characters), with their ids for the record tools.",
			roles: ["event-admin", "club-admin"],
			annotations: READ,
			inputSchema: z.object({ search: z.string().min(3) }),
			run: async ({ search }) =>
				(await players.searchPlayers({ searchText: search })).map((p) => ({
					id: p.id,
					firstName: p.firstName,
					lastName: p.lastName,
					email: p.email,
					ghin: p.ghin ?? null,
					isMember: p.isMember,
				})),
		}),

		// ── Aces ──

		tool({
			name: "list_aces",
			title: "Aces",
			description: "Holes in one, newest first, optionally for one season.",
			roles: ["club-admin"],
			annotations: READ,
			inputSchema: z.object({ season: season.optional() }),
			run: ({ season }) => records.aces(season),
		}),

		tool({
			name: "save_ace",
			title: "Add or change an ace",
			description:
				"Records a hole in one, or changes one when given aceId. A new ace needs season, holeName (e.g. East 7), and playerId (from find_players); shotDate is YYYY-MM-DD or null." +
				APPLY_NOTE,
			roles: ["club-admin"],
			annotations: WRITE,
			inputSchema: z.object({
				aceId: id.optional(),
				season: season.optional(),
				holeName: z.string().optional(),
				playerId: id.optional(),
				shotDate: z.iso.date().nullable().optional(),
				apply,
			}),
			run: async ({ aceId, apply, ...fields }, ctx) => {
				const changes = given(fields)
				if (aceId === undefined) {
					if (!apply) return { dryRun: true, wouldAdd: changes }
					return records.createAce(changes, ctx.audit)
				}
				if (Object.keys(changes).length === 0) throw new ToolError("Give at least one change")
				if (!apply) {
					const ace = await records.ace(aceId)
					const before = {
						season: ace.season,
						holeName: ace.holeName,
						playerId: ace.player.id,
						shotDate: ace.shotDate,
					}
					return { dryRun: true, aceId, before, after: { ...before, ...changes } }
				}
				return records.updateAce(aceId, changes, ctx.audit)
			},
		}),

		tool({
			name: "delete_ace",
			title: "Delete an ace",
			description: "Deletes a hole in one." + APPLY_NOTE,
			roles: ["club-admin"],
			annotations: WRITE,
			inputSchema: z.object({ aceId: id, apply }),
			run: async ({ aceId, apply }, ctx) => {
				if (!apply) return { dryRun: true, wouldDelete: await records.ace(aceId) }
				await records.deleteAce(aceId, ctx.audit)
				return { deleted: aceId }
			},
		}),

		// ── Board members ──

		tool({
			name: "list_board_members",
			title: "Board members",
			description: "Board members, with their role and the last season of their term.",
			roles: ["club-admin"],
			annotations: READ,
			run: () => records.boardMembers(),
		}),

		tool({
			name: "save_board_member",
			title: "Add or change a board member",
			description:
				"Adds a board member, or changes one when given memberId. A new member needs playerId (from find_players), role, and termExpires (the last season of the term). This does not grant the Board role for the document library." +
				APPLY_NOTE,
			roles: ["club-admin"],
			annotations: WRITE,
			inputSchema: z.object({
				memberId: id.optional(),
				playerId: id.optional(),
				role: z.string().optional(),
				termExpires: season.optional(),
				apply,
			}),
			run: async ({ memberId, apply, ...fields }, ctx) => {
				const changes = given(fields)
				if (memberId === undefined) {
					if (!apply) return { dryRun: true, wouldAdd: changes }
					return records.createBoardMember(changes, ctx.audit)
				}
				if (Object.keys(changes).length === 0) throw new ToolError("Give at least one change")
				if (!apply) {
					const member = await records.boardMember(memberId)
					const before = {
						playerId: member.player.id,
						role: member.role,
						termExpires: member.termExpires,
					}
					return { dryRun: true, memberId, before, after: { ...before, ...changes } }
				}
				return records.updateBoardMember(memberId, changes, ctx.audit)
			},
		}),

		tool({
			name: "delete_board_member",
			title: "Remove a board member",
			description: "Removes someone from the board list. Their player record stays." + APPLY_NOTE,
			roles: ["club-admin"],
			annotations: WRITE,
			inputSchema: z.object({ memberId: id, apply }),
			run: async ({ memberId, apply }, ctx) => {
				if (!apply) return { dryRun: true, wouldRemove: await records.boardMember(memberId) }
				await records.deleteBoardMember(memberId, ctx.audit)
				return { removed: memberId }
			},
		}),

		// ── Dam Cup ──

		tool({
			name: "list_dam_cup",
			title: "Dam Cup results",
			description: "Dam Cup results, one per season, newest first.",
			roles: ["club-admin"],
			annotations: READ,
			run: () => records.damCups(),
		}),

		tool({
			name: "save_dam_cup",
			title: "Add or change a Dam Cup result",
			description:
				"Records a season's Dam Cup result, or changes one when given damCupId. A new result needs season, goodGuys, badGuys, and site. Each season has one result." +
				APPLY_NOTE,
			roles: ["club-admin"],
			annotations: WRITE,
			inputSchema: z.object({
				damCupId: id.optional(),
				season: season.optional(),
				goodGuys: points.optional(),
				badGuys: points.optional(),
				site: z.string().optional(),
				apply,
			}),
			run: async ({ damCupId, apply, ...fields }, ctx) => {
				const changes = given(fields)
				if (damCupId === undefined) {
					if (!apply) {
						const taken = (await records.damCups()).find((d) => d.season === changes.season)
						return {
							dryRun: true,
							wouldAdd: changes,
							refused: taken ? `${taken.season} already has a result (damCupId ${taken.id})` : null,
						}
					}
					return records.createDamCup(changes, ctx.audit)
				}
				if (Object.keys(changes).length === 0) throw new ToolError("Give at least one change")
				if (!apply) {
					const result = await records.damCup(damCupId)
					const before = {
						season: result.season,
						goodGuys: result.goodGuys,
						badGuys: result.badGuys,
						site: result.site,
					}
					return { dryRun: true, damCupId, before, after: { ...before, ...changes } }
				}
				return records.updateDamCup(damCupId, changes, ctx.audit)
			},
		}),

		tool({
			name: "delete_dam_cup",
			title: "Delete a Dam Cup result",
			description: "Deletes a season's Dam Cup result." + APPLY_NOTE,
			roles: ["club-admin"],
			annotations: WRITE,
			inputSchema: z.object({ damCupId: id, apply }),
			run: async ({ damCupId, apply }, ctx) => {
				if (!apply) return { dryRun: true, wouldDelete: await records.damCup(damCupId) }
				await records.deleteDamCup(damCupId, ctx.audit)
				return { deleted: damCupId }
			},
		}),
	]
}
