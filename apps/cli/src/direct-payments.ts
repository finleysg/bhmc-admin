import { DirectPaymentMethods, type EventDirectPayments } from "@repo/domain/types"

import type { CommandContext } from "./commands"
import { CliError } from "./errors"
import { eventIdOf } from "./preparation"

const positive = (value: string, what: string) => {
	const n = Number(value)
	if (!Number.isFinite(n) || n <= 0) throw new CliError(`Not ${what}: ${value}`)
	return n
}

/** Money paid directly for an event, outside registration. */
export function directPaymentsList(ctx: CommandContext, eventId: string) {
	return ctx.api.get<EventDirectPayments>(`/events/${eventIdOf(eventId)}/direct-payments`)
}

/** Documents money paid directly in an unusual situation. No registration changes. */
export async function directPaymentsAdd(
	ctx: CommandContext,
	eventId: string,
	amount: string,
	options: { method: string; note: string; paidBy: string; apply?: boolean },
) {
	const id = eventIdOf(eventId)
	const method = DirectPaymentMethods.find((m) => m.toLowerCase() === options.method.toLowerCase())
	if (!method) throw new CliError(`--method is one of: ${DirectPaymentMethods.join(", ")}`)
	const body = {
		method,
		amount: positive(amount, "an amount"),
		paidBy: options.paidBy,
		note: options.note,
	}
	if (!options.apply) return { dryRun: true, wouldRecord: body }
	return ctx.api.request<EventDirectPayments>("POST", `/events/${id}/direct-payments`, body)
}

/** Voids an entry recorded by mistake. */
export async function directPaymentsVoid(
	ctx: CommandContext,
	eventId: string,
	entryId: string,
	options: { reason: string; apply?: boolean },
) {
	const id = eventIdOf(eventId)
	const entry = positive(entryId, "an entry id")
	if (!options.apply) {
		const { entries } = await ctx.api.get<EventDirectPayments>(`/events/${id}/direct-payments`)
		const found = entries.find((e) => e.id === entry)
		if (!found) throw new CliError(`No direct payment ${entry} in event ${id}`)
		return { dryRun: true, wouldVoid: found }
	}
	return ctx.api.request<EventDirectPayments>(
		"POST",
		`/events/${id}/direct-payments/${entry}/void`,
		{
			reason: options.reason,
		},
	)
}
