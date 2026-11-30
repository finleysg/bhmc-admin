import type { TagUsage } from "@repo/domain/types"

/** "3 photos, 1 event", or "Unused". */
export function tagUses(tag: Pick<TagUsage, "photos" | "documents" | "events">): string {
	const parts = [
		[tag.photos, "photo"],
		[tag.documents, "document"],
		[tag.events, "event"],
	] as const
	const used = parts.filter(([n]) => n > 0).map(([n, what]) => `${n} ${what}${n === 1 ? "" : "s"}`)
	return used.length ? used.join(", ") : "Unused"
}
