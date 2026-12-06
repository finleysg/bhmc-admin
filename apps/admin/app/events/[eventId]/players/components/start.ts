import { getStart, type SlotStart } from "@repo/domain/functions"
import type { ClubEvent, Hole } from "@repo/domain/types"

/** A start's label, e.g. "8:10 AM" or "8B"; null when the event's setup can't say. */
export function startOf(event: ClubEvent, slot: SlotStart, holes: Hole[]): string | null {
	try {
		const start = getStart(event, slot, holes)
		return start === "N/A" ? null : start
	} catch {
		return null
	}
}
