import { getAmount } from "@repo/domain/functions"

import { toEventFee } from "../events/mappers"
import { toPlayer } from "./mappers"

/** What a player pays for an event fee: the session's amount, else the override when it applies. */
export function feeAmountFor(
	fee: Parameters<typeof toEventFee>[0],
	player: Parameters<typeof toPlayer>[0],
	sessionFee: { amount: string } | null | undefined,
	eventStartDate: string,
): number {
	return sessionFee
		? Number(sessionFee.amount)
		: getAmount(toEventFee(fee), toPlayer(player), new Date(eventStartDate))
}
