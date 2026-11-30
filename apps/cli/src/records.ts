import type { Ace, BoardMember, DamCupResult, Player } from "@repo/domain/types"

import type { CommandContext } from "./commands"
import { CliError } from "./errors"

/**
 * Club records (admin modernization slice 9): aces, board members, and Dam Cup results.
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

async function find<T extends { id: number }>(list: Promise<T[]>, id: number, what: string) {
	const found = (await list).find((r) => r.id === id)
	if (!found) throw new CliError(`No ${what} ${id}`, 404)
	return found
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

export function acesList(ctx: CommandContext, options: { season?: string }) {
	const query = options.season ? `?season=${seasonOf(options.season)}` : ""
	return ctx.api.get<Ace[]>(`/aces${query}`)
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
		const ace = await find(acesList(ctx, {}), aceId, "ace")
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
	if (!options.apply)
		return { dryRun: true, wouldDelete: await find(acesList(ctx, {}), aceId, "ace") }
	await ctx.api.request("DELETE", `/aces/${aceId}`)
	return { deleted: aceId }
}

// ── Board members ──────────────────────────────────────────────────────

export function boardList(ctx: CommandContext) {
	return ctx.api.get<BoardMember[]>("/board-members")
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
		const member = await find(boardList(ctx), memberId, "board member")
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
		return { dryRun: true, wouldRemove: await find(boardList(ctx), memberId, "board member") }
	}
	await ctx.api.request("DELETE", `/board-members/${memberId}`)
	return { removed: memberId }
}

// ── Dam Cup ────────────────────────────────────────────────────────────

export function damCupList(ctx: CommandContext) {
	return ctx.api.get<DamCupResult[]>("/dam-cup")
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
		const taken = (await damCupList(ctx)).find((d) => d.season === fields.season)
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
		const result = await find(damCupList(ctx), damCupId, "Dam Cup result")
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
		return { dryRun: true, wouldDelete: await find(damCupList(ctx), damCupId, "Dam Cup result") }
	}
	await ctx.api.request("DELETE", `/dam-cup/${damCupId}`)
	return { deleted: damCupId }
}
