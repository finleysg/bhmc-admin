import {
	LIBRARY_MAX_DEPTH,
	type LibraryDisposition,
	type LibraryFolderNode,
} from "@repo/domain/types"

/** The admin route that redirects to a version's signed URL, to open or download it. */
export const versionHref = (fileId: number, version: number, disposition: LibraryDisposition) =>
	`/api/library/files/${fileId}/versions/${version}?disposition=${disposition}`

/** Stored timestamps are UTC ("2026-11-28 14:05:00"); show them in the club's time zone. */
export function formatWhen(value: string): string {
	return new Date(`${value.replace(" ", "T")}Z`).toLocaleString("en-US", {
		timeZone: "America/Chicago",
		dateStyle: "medium",
		timeStyle: "short",
	})
}

export function formatSize(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`
	if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** A folder's ancestors and itself, outermost first. Empty for the root (null). */
export function folderChain(folders: LibraryFolderNode[], id: number | null): LibraryFolderNode[] {
	const byId = new Map(folders.map((f) => [f.id, f]))
	const chain: LibraryFolderNode[] = []
	let current = id === null ? undefined : byId.get(id)
	while (current) {
		chain.unshift(current)
		current = current.parentId === null ? undefined : byId.get(current.parentId)
	}
	return chain
}

/** "Minutes / 2026", or "Library" for the root. */
export function folderLabel(folders: LibraryFolderNode[], id: number | null): string {
	const chain = folderChain(folders, id)
	return chain.length === 0 ? "Library" : chain.map((f) => f.name).join(" / ")
}

/** The folder and every folder below it. */
export function subtreeIds(folders: LibraryFolderNode[], id: number): Set<number> {
	const ids = new Set([id])
	let grew = true
	while (grew) {
		grew = false
		for (const f of folders) {
			if (f.parentId !== null && ids.has(f.parentId) && !ids.has(f.id)) {
				ids.add(f.id)
				grew = true
			}
		}
	}
	return ids
}

/** Levels in the folder's subtree, counting itself (a folder with no subfolders is 1). */
function subtreeHeight(folders: LibraryFolderNode[], id: number): number {
	const children = folders.filter((f) => f.parentId === id)
	return 1 + Math.max(0, ...children.map((c) => subtreeHeight(folders, c.id)))
}

/**
 * Folders a folder may move into (null is the root): not itself or below it,
 * and not so deep that its subtree would pass the depth limit.
 */
export function folderMoveTargets(folders: LibraryFolderNode[], id: number): (number | null)[] {
	const excluded = subtreeIds(folders, id)
	const height = subtreeHeight(folders, id)
	const targets: (number | null)[] = [null]
	for (const f of folders) {
		if (excluded.has(f.id)) continue
		if (folderChain(folders, f.id).length + height <= LIBRARY_MAX_DEPTH) targets.push(f.id)
	}
	return targets
}

/** True when the folder, or one above it, is restricted. */
export function isRestricted(folders: LibraryFolderNode[], id: number | null): boolean {
	return folderChain(folders, id).some((f) => f.restricted)
}

/**
 * True when moving from one folder to another may show the item to more people: the
 * destination is not limited by every restricted folder that limits the source.
 */
export function widensAccess(
	folders: LibraryFolderNode[],
	from: number | null,
	to: number | null,
): boolean {
	const restricted = (id: number | null) =>
		new Set(
			folderChain(folders, id)
				.filter((f) => f.restricted)
				.map((f) => f.id),
		)
	const destination = restricted(to)
	return [...restricted(from)].some((id) => !destination.has(id))
}
