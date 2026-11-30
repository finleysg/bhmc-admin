import { readFile } from "node:fs/promises"

import {
	type Ace,
	type BoardMember,
	type DamCupResult,
	FeeRestrictionChoices,
	type FeeTypeUsage,
	PayoutTypeChoices,
	type Page,
	type Player,
	type Policy,
	POLICY_TYPES,
	type PolicyTypeCode,
} from "@repo/domain/types"

import type { CommandContext } from "./commands"
import { CliError } from "./errors"
import { listQuery, type ListOptions } from "./paging"

/**
 * Club records (admin modernization slice 9): aces, board members, Dam Cup results, fee types,
 * and policies.
 * Writes are dry runs unless `apply`; an update changes only the options given.
 */

function positiveId(value: string, what: string): number {
	const n = Number(value)
	if (!Number.isInteger(n) || n <= 0) throw new CliError(`Not a ${what}: ${value}`)
	return n
}

function seasonOf(value: string): number {
	const n = Number(value)
	if (!Number.isInteger(n) || n < 1900 || n > 2100) throw new CliError(`Not a season: ${value}`)
	return n
}

function pointsOf(value: string): number {
	const n = Number(value)
	if (!Number.isFinite(n) || n < 0 || n > 99.5 || (n * 2) % 1 !== 0) {
		throw new CliError(`Not whole or half points: ${value}`)
	}
	return n
}

function dateOf(value: string): string | null {
	if (value === "none") return null
	if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new CliError(`Not a date (YYYY-MM-DD): ${value}`)
	return value
}

/** The options given, converted; missing ones are left out. */
function given<T extends Record<string, unknown>>(fields: T): Partial<T> {
	return Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as Partial<T>
}

function requireChanges(changes: Record<string, unknown>, hint: string): void {
	if (Object.keys(changes).length === 0) throw new CliError(`Give at least one of ${hint}`)
}

// ── Players ────────────────────────────────────────────────────────────

/** Players matching a name, GHIN, or email, for the ids the record commands take. */
export async function playersFind(ctx: CommandContext, text: string) {
	if (text.trim().length < 3) throw new CliError("Give at least 3 characters")
	const players = await ctx.api.get<Player[]>(
		`/registration/players?${new URLSearchParams({ searchText: text.trim() })}`,
	)
	return players.map((p) => ({
		id: p.id,
		firstName: p.firstName,
		lastName: p.lastName,
		email: p.email,
		ghin: p.ghin ?? null,
	}))
}

// ── Aces ───────────────────────────────────────────────────────────────

export function acesList(ctx: CommandContext, options: ListOptions & { season?: string }) {
	const query = listQuery(options, {
		season: options.season === undefined ? undefined : seasonOf(options.season),
	})
	return ctx.api.get<Page<Ace>>(`/aces${query}`)
}

type AceOptions = {
	season?: string
	hole?: string
	player?: string
	date?: string
	apply?: boolean
}

function aceFields(options: AceOptions) {
	return given({
		season: options.season === undefined ? undefined : seasonOf(options.season),
		holeName: options.hole,
		playerId: options.player === undefined ? undefined : positiveId(options.player, "player id"),
		shotDate: options.date === undefined ? undefined : dateOf(options.date),
	})
}

export async function acesAdd(ctx: CommandContext, options: AceOptions) {
	const fields = aceFields(options)
	if (fields.season === undefined || !fields.holeName || fields.playerId === undefined) {
		throw new CliError("Give --season, --hole, and --player")
	}
	if (!options.apply) return { dryRun: true, wouldAdd: fields }
	return ctx.api.request<Ace>("POST", "/aces", fields)
}

export async function acesUpdate(ctx: CommandContext, id: string, options: AceOptions) {
	const aceId = positiveId(id, "ace id")
	const changes = aceFields(options)
	requireChanges(changes, "--season, --hole, --player, --date")
	if (!options.apply) {
		const ace = await ctx.api.get<Ace>(`/aces/${aceId}`)
		const before = {
			season: ace.season,
			holeName: ace.holeName,
			playerId: ace.player.id,
			shotDate: ace.shotDate,
		}
		return { dryRun: true, aceId, before, after: { ...before, ...changes } }
	}
	return ctx.api.request<Ace>("PATCH", `/aces/${aceId}`, changes)
}

export async function acesDelete(ctx: CommandContext, id: string, options: { apply?: boolean }) {
	const aceId = positiveId(id, "ace id")
	if (!options.apply) return { dryRun: true, wouldDelete: await ctx.api.get<Ace>(`/aces/${aceId}`) }
	await ctx.api.request("DELETE", `/aces/${aceId}`)
	return { deleted: aceId }
}

// ── Board members ──────────────────────────────────────────────────────

export function boardList(ctx: CommandContext, options: ListOptions) {
	return ctx.api.get<Page<BoardMember>>(`/board-members${listQuery(options)}`)
}

type BoardOptions = { player?: string; role?: string; term?: string; apply?: boolean }

function boardFields(options: BoardOptions) {
	return given({
		playerId: options.player === undefined ? undefined : positiveId(options.player, "player id"),
		role: options.role,
		termExpires: options.term === undefined ? undefined : seasonOf(options.term),
	})
}

export async function boardAdd(ctx: CommandContext, options: BoardOptions) {
	const fields = boardFields(options)
	if (fields.playerId === undefined || !fields.role || fields.termExpires === undefined) {
		throw new CliError("Give --player, --role, and --term")
	}
	if (!options.apply) return { dryRun: true, wouldAdd: fields }
	return ctx.api.request<BoardMember>("POST", "/board-members", fields)
}

export async function boardUpdate(ctx: CommandContext, id: string, options: BoardOptions) {
	const memberId = positiveId(id, "board member id")
	const changes = boardFields(options)
	requireChanges(changes, "--player, --role, --term")
	if (!options.apply) {
		const member = await ctx.api.get<BoardMember>(`/board-members/${memberId}`)
		const before = {
			playerId: member.player.id,
			role: member.role,
			termExpires: member.termExpires,
		}
		return { dryRun: true, memberId, before, after: { ...before, ...changes } }
	}
	return ctx.api.request<BoardMember>("PATCH", `/board-members/${memberId}`, changes)
}

export async function boardRemove(ctx: CommandContext, id: string, options: { apply?: boolean }) {
	const memberId = positiveId(id, "board member id")
	if (!options.apply) {
		return {
			dryRun: true,
			wouldRemove: await ctx.api.get<BoardMember>(`/board-members/${memberId}`),
		}
	}
	await ctx.api.request("DELETE", `/board-members/${memberId}`)
	return { removed: memberId }
}

// ── Dam Cup ────────────────────────────────────────────────────────────

export function damCupList(ctx: CommandContext, options: ListOptions) {
	return ctx.api.get<Page<DamCupResult>>(`/dam-cup${listQuery(options)}`)
}

type DamCupOptions = {
	season?: string
	good?: string
	bad?: string
	site?: string
	apply?: boolean
}

function damCupFields(options: DamCupOptions) {
	return given({
		season: options.season === undefined ? undefined : seasonOf(options.season),
		goodGuys: options.good === undefined ? undefined : pointsOf(options.good),
		badGuys: options.bad === undefined ? undefined : pointsOf(options.bad),
		site: options.site,
	})
}

export async function damCupAdd(ctx: CommandContext, options: DamCupOptions) {
	const fields = damCupFields(options)
	if (
		fields.season === undefined ||
		fields.goodGuys === undefined ||
		fields.badGuys === undefined ||
		!fields.site
	) {
		throw new CliError("Give --season, --good, --bad, and --site")
	}
	if (!options.apply) {
		const matches = await damCupList(ctx, { search: String(fields.season) })
		const taken = matches.items.find((d) => d.season === fields.season)
		return {
			dryRun: true,
			wouldAdd: fields,
			refused: taken ? `${taken.season} already has a result (id ${taken.id})` : null,
		}
	}
	return ctx.api.request<DamCupResult>("POST", "/dam-cup", fields)
}

export async function damCupUpdate(ctx: CommandContext, id: string, options: DamCupOptions) {
	const damCupId = positiveId(id, "Dam Cup result id")
	const changes = damCupFields(options)
	requireChanges(changes, "--season, --good, --bad, --site")
	if (!options.apply) {
		const result = await ctx.api.get<DamCupResult>(`/dam-cup/${damCupId}`)
		const before = {
			season: result.season,
			goodGuys: result.goodGuys,
			badGuys: result.badGuys,
			site: result.site,
		}
		return { dryRun: true, damCupId, before, after: { ...before, ...changes } }
	}
	return ctx.api.request<DamCupResult>("PATCH", `/dam-cup/${damCupId}`, changes)
}

export async function damCupDelete(ctx: CommandContext, id: string, options: { apply?: boolean }) {
	const damCupId = positiveId(id, "Dam Cup result id")
	if (!options.apply) {
		return { dryRun: true, wouldDelete: await ctx.api.get<DamCupResult>(`/dam-cup/${damCupId}`) }
	}
	await ctx.api.request("DELETE", `/dam-cup/${damCupId}`)
	return { deleted: damCupId }
}

// ── Fee types (Event Admin) ────────────────────────────────────────────

export function feeTypesList(ctx: CommandContext, options: ListOptions) {
	return ctx.api.get<Page<FeeTypeUsage>>(`/fee-types${listQuery(options)}`)
}

type FeeTypeOptions = {
	name?: string
	code?: string
	payout?: string
	restriction?: string
	apply?: boolean
}

function choice<T extends string>(value: string | undefined, choices: readonly T[], what: string) {
	if (value === undefined) return undefined
	const match = choices.find((c) => c.toLowerCase() === value.toLowerCase())
	if (!match) throw new CliError(`Not a ${what}: ${value}. Choose ${choices.join(", ")}`)
	return match
}

function feeTypeFields(options: FeeTypeOptions) {
	return given({
		name: options.name,
		code: options.code,
		payout: choice(options.payout, Object.values(PayoutTypeChoices), "payout type"),
		restriction: choice(options.restriction, Object.values(FeeRestrictionChoices), "restriction"),
	})
}

export async function feeTypesAdd(ctx: CommandContext, options: FeeTypeOptions) {
	const fields = feeTypeFields(options)
	if (!fields.name || !fields.code) throw new CliError("Give --name and --code")
	if (!options.apply) return { dryRun: true, wouldAdd: fields }
	return ctx.api.request<FeeTypeUsage>("POST", "/fee-types", fields)
}

export async function feeTypesUpdate(ctx: CommandContext, id: string, options: FeeTypeOptions) {
	const feeTypeId = positiveId(id, "fee type id")
	const changes = feeTypeFields(options)
	requireChanges(changes, "--name, --code, --payout, --restriction")
	if (!options.apply) {
		const current = await ctx.api.get<FeeTypeUsage>(`/fee-types/${feeTypeId}`)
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
	return ctx.api.request<FeeTypeUsage>("PATCH", `/fee-types/${feeTypeId}`, changes)
}

export async function feeTypesDelete(
	ctx: CommandContext,
	id: string,
	options: { apply?: boolean },
) {
	const feeTypeId = positiveId(id, "fee type id")
	if (!options.apply) {
		const current = await ctx.api.get<FeeTypeUsage>(`/fee-types/${feeTypeId}`)
		return {
			dryRun: true,
			wouldDelete: current,
			refused: current.eventFees > 0 ? `Used by ${current.eventFees} event fees` : null,
		}
	}
	await ctx.api.request("DELETE", `/fee-types/${feeTypeId}`)
	return { deleted: feeTypeId }
}

// ── Policies ───────────────────────────────────────────────────────────

function policyTypeOf(value: string): PolicyTypeCode {
	const code = value.toUpperCase()
	if (!(code in POLICY_TYPES)) {
		const choices = Object.entries(POLICY_TYPES)
			.map(([c, label]) => `${c} (${label})`)
			.join(", ")
		throw new CliError(`Not a policy type: ${value}. Types: ${choices}`)
	}
	return code as PolicyTypeCode
}

export function policiesList(ctx: CommandContext, options: ListOptions & { type?: string }) {
	const query = listQuery(options, {
		type: options.type === undefined ? undefined : policyTypeOf(options.type),
	})
	return ctx.api.get<Page<Policy>>(`/policies${query}`)
}

export function policiesShow(ctx: CommandContext, id: string) {
	return ctx.api.get<Policy>(`/policies/${positiveId(id, "policy id")}`)
}

type PolicyOptions = { type?: string; title?: string; file?: string; apply?: boolean }

/** The policy's text comes from a markdown file (--file). */
async function policyFields(options: PolicyOptions) {
	let description: string | undefined
	if (options.file !== undefined) {
		description = await readFile(options.file, "utf8").catch(() => {
			throw new CliError(`No such file: ${options.file}`)
		})
	}
	return given({
		policyType: options.type === undefined ? undefined : policyTypeOf(options.type),
		title: options.title,
		description,
	})
}

export async function policiesAdd(ctx: CommandContext, options: PolicyOptions) {
	const fields = await policyFields(options)
	if (!fields.policyType || !fields.title || !fields.description?.trim()) {
		throw new CliError("Give --type, --title, and --file (the text, in markdown)")
	}
	if (!options.apply) return { dryRun: true, wouldAdd: fields }
	return ctx.api.request<Policy>("POST", "/policies", fields)
}

export async function policiesUpdate(ctx: CommandContext, id: string, options: PolicyOptions) {
	const policyId = positiveId(id, "policy id")
	const changes = await policyFields(options)
	requireChanges(changes, "--type, --title, --file")
	if (!options.apply) {
		const current = await policiesShow(ctx, id)
		const before = {
			policyType: current.policyType,
			title: current.title,
			description: current.description,
		}
		return { dryRun: true, policyId, before, after: { ...before, ...changes } }
	}
	return ctx.api.request<Policy>("PATCH", `/policies/${policyId}`, changes)
}

export async function policiesDelete(
	ctx: CommandContext,
	id: string,
	options: { apply?: boolean },
) {
	const policyId = positiveId(id, "policy id")
	if (!options.apply) return { dryRun: true, wouldDelete: await policiesShow(ctx, id) }
	await ctx.api.request("DELETE", `/policies/${policyId}`)
	return { deleted: policyId }
}
