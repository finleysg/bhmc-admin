import { z } from "zod"

import {
	FeeRestrictionChoices,
	PayoutTypeChoices,
	POLICY_TYPES,
	type PolicyTypeCode,
} from "@repo/domain/types"

import type { FeeTypesService, PoliciesService, RecordsService } from "../records"
import type { PlayerService } from "../registration"

import {
	apply,
	APPLY_NOTE,
	id,
	listInput,
	pagingOf,
	READ,
	tool,
	ToolError,
	WRITE,
	type McpTool,
} from "./mcp-tool"

const season = z.number().int().min(1900).max(2100)
const points = z.number().min(0).max(99.5).describe("Whole or half points")

const policyType = z
	.enum(Object.keys(POLICY_TYPES) as [PolicyTypeCode, ...PolicyTypeCode[]])
	.describe(
		`The tab of the public policies page: ${Object.entries(POLICY_TYPES)
			.map(([code, label]) => `${code} ${label}`)
			.join(", ")}`,
	)

export interface RecordToolServices {
	records: RecordsService
	players: PlayerService
	feeTypes: FeeTypesService
	policies: PoliciesService
}

/** Only the fields that were given. */
function given<T extends Record<string, unknown>>(fields: T): Partial<T> {
	return Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as Partial<T>
}

/**
 * Club records (admin modernization slice 9): aces, board members, Dam Cup results, fee types,
 * and policies, with a player lookup for the records that name a player. Save tools add a record, or
 * change one when given its id (only the fields given change).
 */
export function recordTools({
	records,
	players,
	feeTypes,
	policies,
}: RecordToolServices): McpTool[] {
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
			description:
				"Holes in one, newest first, matching a player's name or the hole, optionally for one season. Returns one page.",
			roles: ["club-admin"],
			annotations: READ,
			inputSchema: z.object({ ...listInput, season: season.optional() }),
			run: ({ search, season, ...paging }) => records.aces({ q: search, season }, pagingOf(paging)),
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
			description:
				"Board members matching a name or role, with their role and the last season of their term. Returns one page.",
			roles: ["club-admin"],
			annotations: READ,
			inputSchema: z.object(listInput),
			run: ({ search, ...paging }) => records.boardMembers({ q: search }, pagingOf(paging)),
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
			description:
				"Dam Cup results, one per season, newest first, matching a site or season. Returns one page.",
			roles: ["club-admin"],
			annotations: READ,
			inputSchema: z.object(listInput),
			run: ({ search, ...paging }) => records.damCups({ q: search }, pagingOf(paging)),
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
						const taken =
							changes.season === undefined ? null : await records.damCupForSeason(changes.season)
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

		// ── Fee types (Event Admin) ──

		tool({
			name: "list_fee_types",
			title: "Fee types",
			description:
				"The kinds of event fee matching a name or code, with their code, payout type, who they apply to, and how many event fees use each. Returns one page.",
			roles: ["event-admin"],
			annotations: READ,
			inputSchema: z.object(listInput),
			run: ({ search, ...paging }) => feeTypes.list({ q: search }, pagingOf(paging)),
		}),

		tool({
			name: "save_fee_type",
			title: "Add or change a fee type",
			description:
				"Adds a fee type, or changes one when given feeTypeId. A new fee type needs name and code; payout defaults to Credit and restriction to None (everyone). A new name shows on the public pages of events that use it." +
				APPLY_NOTE,
			roles: ["event-admin"],
			annotations: WRITE,
			inputSchema: z.object({
				feeTypeId: id.optional(),
				name: z.string().optional(),
				code: z.string().max(3).optional(),
				payout: z.enum(PayoutTypeChoices).optional(),
				restriction: z.enum(FeeRestrictionChoices).optional().describe("Who can choose the fee"),
				apply,
			}),
			run: async ({ feeTypeId, apply, ...fields }, ctx) => {
				const changes = given(fields)
				if (feeTypeId === undefined) {
					if (!apply) return { dryRun: true, wouldAdd: changes }
					return feeTypes.create(changes, ctx.audit)
				}
				if (Object.keys(changes).length === 0) throw new ToolError("Give at least one change")
				if (!apply) {
					const current = await feeTypes.get(feeTypeId)
					const before = {
						name: current.name,
						code: current.code,
						payout: current.payout,
						restriction: current.restriction,
					}
					return {
						dryRun: true,
						feeTypeId,
						usedByEventFees: current.eventFees,
						before,
						after: { ...before, ...changes },
					}
				}
				return feeTypes.update(feeTypeId, changes, ctx.audit)
			},
		}),

		tool({
			name: "delete_fee_type",
			title: "Delete a fee type",
			description: "Deletes a fee type no event fee uses." + APPLY_NOTE,
			roles: ["event-admin"],
			annotations: WRITE,
			inputSchema: z.object({ feeTypeId: id, apply }),
			run: async ({ feeTypeId, apply }, ctx) => {
				if (!apply) {
					const current = await feeTypes.get(feeTypeId)
					return {
						dryRun: true,
						wouldDelete: current,
						refused: current.eventFees > 0 ? `Used by ${current.eventFees} event fees` : null,
					}
				}
				await feeTypes.delete(feeTypeId, ctx.audit)
				return { deleted: feeTypeId }
			},
		}),

		// ── Policies ──

		tool({
			name: "list_policies",
			title: "Policies",
			description:
				"Policies, local rules, and FAQs on the public policies page, matching a title or text, with their markdown text, optionally for one tab. Returns one page.",
			roles: ["club-admin"],
			annotations: READ,
			inputSchema: z.object({ ...listInput, policyType: policyType.optional() }),
			run: ({ search, policyType, ...paging }) =>
				policies.list({ q: search, type: policyType }, pagingOf(paging)),
		}),

		tool({
			name: "save_policy",
			title: "Add or change a policy",
			description:
				"Adds a policy, or changes one when given policyId. A new policy needs policyType, title, and description (markdown). The dry run shows the whole text before and after." +
				APPLY_NOTE,
			roles: ["club-admin"],
			annotations: WRITE,
			inputSchema: z.object({
				policyId: id.optional(),
				policyType: policyType.optional(),
				title: z.string().optional(),
				description: z.string().optional().describe("Markdown"),
				apply,
			}),
			run: async ({ policyId, apply, ...fields }, ctx) => {
				const changes = given(fields)
				if (policyId === undefined) {
					if (!apply) return { dryRun: true, wouldAdd: changes }
					return policies.create(changes, ctx.audit)
				}
				if (Object.keys(changes).length === 0) throw new ToolError("Give at least one change")
				if (!apply) {
					const current = await policies.get(policyId)
					const before = {
						policyType: current.policyType,
						title: current.title,
						description: current.description,
					}
					return { dryRun: true, policyId, before, after: { ...before, ...changes } }
				}
				return policies.update(policyId, changes, ctx.audit)
			},
		}),

		tool({
			name: "delete_policy",
			title: "Delete a policy",
			description: "Deletes a policy from the public policies page." + APPLY_NOTE,
			roles: ["club-admin"],
			annotations: WRITE,
			inputSchema: z.object({ policyId: id, apply }),
			run: async ({ policyId, apply }, ctx) => {
				if (!apply) return { dryRun: true, wouldDelete: await policies.get(policyId) }
				await policies.delete(policyId, ctx.audit)
				return { deleted: policyId }
			},
		}),
	]
}
