import { LIBRARY_MAX_DEPTH, type AdminRole } from "@repo/domain/types"

/** A live folder with the roles of its restriction (empty when not restricted). */
export interface TreeFolder {
	id: number
	name: string
	parentId: number | null
	restricted: boolean
	roles: AdminRole[]
}

/**
 * The library's live folder tree (it is small, so it is loaded whole) and who can see what.
 * A member sees a folder only if they hold one of the roles of every restricted folder from
 * the top down to it. Document admins see every folder.
 */
export class FolderTree {
	readonly byId: Map<number, TreeFolder>
	readonly visible: Set<number>

	constructor(
		folders: TreeFolder[],
		userRoles: AdminRole[],
		readonly isDocumentAdmin: boolean,
	) {
		this.byId = new Map(folders.map((f) => [f.id, f]))
		this.visible = new Set()
		const seen = new Map<number, boolean>()
		const canSee = (folder: TreeFolder): boolean => {
			const known = seen.get(folder.id)
			if (known !== undefined) return known
			seen.set(folder.id, false) // guards against a cycle in bad data
			const parent = folder.parentId === null ? null : this.byId.get(folder.parentId)
			// A folder whose parent is not live (in Trash) is not reachable.
			const parentOk = folder.parentId === null ? true : parent ? canSee(parent) : false
			const ok =
				parentOk &&
				(isDocumentAdmin ||
					!folder.restricted ||
					folder.roles.some((role) => userRoles.includes(role)))
			seen.set(folder.id, ok)
			return ok
		}
		for (const folder of folders) if (canSee(folder)) this.visible.add(folder.id)
	}

	/** True for the root (null) and every visible folder. */
	canSee(folderId: number | null): boolean {
		return folderId === null || this.visible.has(folderId)
	}

	/** The folder and its ancestors, outermost first. */
	path(folderId: number | null): TreeFolder[] {
		const path: TreeFolder[] = []
		let current = folderId === null ? undefined : this.byId.get(folderId)
		while (current && path.length <= LIBRARY_MAX_DEPTH + 1) {
			path.unshift(current)
			current = current.parentId === null ? undefined : this.byId.get(current.parentId)
		}
		return path
	}

	/** Level of a folder: 1 for a top-level folder, 0 for the root. */
	depth(folderId: number | null): number {
		return this.path(folderId).length
	}

	/** The folder and every live folder below it. */
	subtree(folderId: number): number[] {
		const ids = [folderId]
		for (let i = 0; i < ids.length; i++) {
			for (const f of this.byId.values()) if (f.parentId === ids[i]) ids.push(f.id)
		}
		return ids
	}

	/** Levels in a folder's subtree, counting itself (1 for a folder with no subfolders). */
	height(folderId: number): number {
		const children = [...this.byId.values()].filter((f) => f.parentId === folderId)
		return 1 + Math.max(0, ...children.map((c) => this.height(c.id)))
	}
}
