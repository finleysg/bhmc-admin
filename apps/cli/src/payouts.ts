import type { EventPayouts, EventPayoutTotals, PayoutMethod } from "@repo/domain/types"

import type { CommandContext } from "./commands"
import { CliError } from "./errors"
import { eventIdOf } from "./preparation"

/** The season's events with payouts, and where each stands. */
export function payoutsList(ctx: CommandContext, options: { season?: string }) {
	const season = options.season ?? String(new Date().getFullYear())
	if (!/^20\d\d$/.test(season)) throw new CliError(`Not a season: ${season}`)
	return ctx.api.get<EventPayoutTotals[]>(`/payouts?season=${season}`)
}

/** One event's payouts, by player. */
export function payoutsShow(ctx: CommandContext, eventId: string) {
	return ctx.api.get<EventPayouts>(`/events/${eventIdOf(eventId)}/payouts`)
}

/** Marks credit payouts Posted or cash payouts Delivered, emailing the players paid. */
export async function payoutsSettle(
	ctx: CommandContext,
	eventId: string,
	kind: string,
	options: { apply?: boolean },
) {
	const id = eventIdOf(eventId)
	const method = ({ credit: "Credit", cash: "Cash" } as Record<string, PayoutMethod>)[kind]
	if (!method) throw new CliError("Settle credit or cash")
	if (options.apply) {
		return ctx.api.request<EventPayouts>("POST", `/events/${id}/payouts/settle`, { method })
	}
	const { groups, warnings } = await ctx.api.get<EventPayouts>(`/events/${id}/payouts`)
	const group = groups.find((g) => g.method === method)
	return {
		dryRun: true,
		status: group?.status ?? "None",
		wouldMark: group?.readyTotal ?? 0,
		players: group?.players.filter((p) => p.status === "Confirmed") ?? [],
		warnings,
	}
}
