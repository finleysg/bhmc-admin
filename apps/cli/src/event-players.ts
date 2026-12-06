import type {
	AvailableSlotGroup,
	DropPlayersPlan,
	DropPlayersResult,
	EventGroup,
	EventPlayerRow,
	MovePlayersPlan,
	MovePlayersResult,
	Page,
	ReplacePlayerPlan,
	ReplacePlayerResult,
	SwapPlayersPlan,
	SwapPlayersResult,
} from "@repo/domain/types"

import type { CommandContext } from "./commands"
import { CliError } from "./errors"
import { listQuery, type ListOptions } from "./paging"
import { eventIdOf } from "./preparation"

function idOf(value: string | undefined, what: string): number {
	const n = Number(value)
	if (value === undefined || !Number.isInteger(n) || n <= 0) {
		throw new CliError(`Give ${what} (a whole number)`)
	}
	return n
}

/** A comma-separated list of ids, e.g. "142629,142630". */
function idsOf(value: string | undefined, what: string): number[] {
	if (!value?.trim()) throw new CliError(`Give ${what}`)
	return value.split(",").map((v) => idOf(v.trim(), what))
}

const groupPath = (eventId: string, registrationId: string) =>
	`/events/${eventIdOf(eventId)}/groups/${idOf(registrationId, "a group id")}`

/** POSTs a change, or its preview (a dry run) unless --apply. */
function change<Plan, Result>(
	ctx: CommandContext,
	path: string,
	body: unknown,
	apply: boolean | undefined,
): Promise<Result | (Plan & { dryRun: true })> {
	if (apply) return ctx.api.request<Result>("POST", path, body)
	return ctx.api
		.request<Plan>("POST", `${path}/preview`, body)
		.then((plan) => ({ dryRun: true as const, ...plan }))
}

/** The event's players by name, with their group, slot, start, and what they've paid. */
export function eventPlayersList(ctx: CommandContext, eventId: string, options: ListOptions) {
	return ctx.api.get<Page<EventPlayerRow>>(
		`/events/${eventIdOf(eventId)}/players${listQuery(options)}`,
	)
}

/** One group: its start, notes, and slots with their players and fees. */
export function groupShow(ctx: CommandContext, eventId: string, registrationId: string) {
	return ctx.api.get<EventGroup>(groupPath(eventId, registrationId))
}

/** The starts on a course with room for a number of players. */
export async function openSpots(
	ctx: CommandContext,
	eventId: string,
	options: { course?: string; players?: string },
) {
	const query = new URLSearchParams({
		courseId: String(idOf(options.course, "--course")),
		players: String(idOf(options.players, "--players")),
	})
	return ctx.api.get<AvailableSlotGroup[]>(`/events/${eventIdOf(eventId)}/open-spots?${query}`)
}

/** Drops players, refunding the given Stripe fees first. */
export async function groupDrop(
	ctx: CommandContext,
	eventId: string,
	registrationId: string,
	options: { slots?: string; refund?: string; apply?: boolean },
) {
	return change<DropPlayersPlan, DropPlayersResult>(
		ctx,
		`${groupPath(eventId, registrationId)}/drop`,
		{
			slotIds: idsOf(options.slots, "--slots"),
			refundFeeIds: options.refund ? idsOf(options.refund, "--refund") : [],
		},
		options.apply,
	)
}

/** Moves players to another start with room for them. */
export async function groupMove(
	ctx: CommandContext,
	eventId: string,
	registrationId: string,
	options: { slots?: string; hole?: string; order?: string; apply?: boolean },
) {
	const order = Number(options.order)
	if (options.order === undefined || !Number.isInteger(order) || order < 0) {
		throw new CliError("Give --order (the start's order, from open-spots)")
	}
	return change<MovePlayersPlan, MovePlayersResult>(
		ctx,
		`${groupPath(eventId, registrationId)}/move`,
		{
			slotIds: idsOf(options.slots, "--slots"),
			holeId: idOf(options.hole, "--hole"),
			startingOrder: order,
		},
		options.apply,
	)
}

/** Puts another player in a slot of the group. */
export async function groupReplace(
	ctx: CommandContext,
	eventId: string,
	registrationId: string,
	options: { slot?: string; player?: string; apply?: boolean },
) {
	return change<ReplacePlayerPlan, ReplacePlayerResult>(
		ctx,
		`${groupPath(eventId, registrationId)}/replace`,
		{ slotId: idOf(options.slot, "--slot"), playerId: idOf(options.player, "--player") },
		options.apply,
	)
}

/** Sets or clears a group's notes. The dry run shows them before and after. */
export async function groupNotes(
	ctx: CommandContext,
	eventId: string,
	registrationId: string,
	options: { text?: string; clear?: boolean; apply?: boolean },
) {
	if (options.text === undefined && !options.clear) throw new CliError("Give --text or --clear")
	const after = options.clear ? null : options.text!.trim() || null
	const path = groupPath(eventId, registrationId)
	if (options.apply) {
		return ctx.api.request<{ registrationId: number; notes: string | null }>(
			"PUT",
			`${path}/notes`,
			{ notes: after },
		)
	}
	const group = await ctx.api.get<EventGroup>(path)
	return { dryRun: true, registrationId: group.id, before: group.notes, after }
}

/** Swaps the players of two slots in different groups. */
export async function swapPlayers(
	ctx: CommandContext,
	eventId: string,
	slotA: string,
	slotB: string,
	options: { apply?: boolean },
) {
	return change<SwapPlayersPlan, SwapPlayersResult>(
		ctx,
		`/events/${eventIdOf(eventId)}/swap`,
		{ slotAId: idOf(slotA, "the first slot"), slotBId: idOf(slotB, "the second slot") },
		options.apply,
	)
}
