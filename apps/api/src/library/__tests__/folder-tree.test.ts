import type { AdminRole } from "@repo/domain/types"

import { FolderTree, type TreeFolder } from "../folder-tree"

const folder = (
	id: number,
	parentId: number | null,
	restricted = false,
	roles: AdminRole[] = [],
): TreeFolder => ({ id, name: `F${id}`, parentId, restricted, roles })

const BOARD: AdminRole[] = ["board"]
const CLUB: AdminRole[] = ["board", "club-admin"]
const BOTH: AdminRole[] = ["board", "club-admin", "event-admin"]

// 1 Minutes
// 2 Executive (restricted: Club Admin, Event Admin)
//   3 Personnel (restricted: Event Admin)
//     4 Reviews
// 5 Orphan, whose parent 99 is in Trash
// 6 Admins only (restricted, no roles)
const folders = [
	folder(1, null),
	folder(2, null, true, ["club-admin", "event-admin"]),
	folder(3, 2, true, ["event-admin"]),
	folder(4, 3),
	folder(5, 99),
	folder(6, null, true),
]

describe("FolderTree visibility", () => {
	it("hides a restricted folder, and everything below it, from members without its roles", () => {
		const tree = new FolderTree(folders, BOARD, false)
		expect([...tree.visible]).toEqual([1])
	})

	it("requires a role of every restricted ancestor (the intersection rule)", () => {
		expect([...new FolderTree(folders, CLUB, false).visible].sort()).toEqual([1, 2])
		expect([...new FolderTree(folders, BOTH, false).visible].sort()).toEqual([1, 2, 3, 4])
	})

	it("lets a holder of a nested role who lacks an outer one see neither", () => {
		const tree = new FolderTree(
			[folder(1, null, true, ["club-admin"]), folder(2, 1, true, ["event-admin"])],
			["board", "event-admin"],
			false,
		)
		expect(tree.visible.size).toBe(0)
	})

	it("shows document admins every live folder, including one restricted to no roles", () => {
		expect([...new FolderTree(folders, BOARD, true).visible].sort()).toEqual([1, 2, 3, 4, 6])
	})

	it("hides folders whose parent is in Trash, and always shows the root", () => {
		const tree = new FolderTree(folders, BOARD, true)
		expect(tree.canSee(5)).toBe(false)
		expect(tree.canSee(null)).toBe(true)
	})
})

describe("FolderTree shape", () => {
	const tree = new FolderTree(folders, BOTH, false)

	it("gives paths outermost first, and depths from 1 at the top", () => {
		expect(tree.path(4).map((f) => f.id)).toEqual([2, 3, 4])
		expect(tree.depth(4)).toBe(3)
		expect(tree.depth(null)).toBe(0)
	})

	it("measures subtrees for the 4-level depth limit", () => {
		expect(tree.subtree(2).sort()).toEqual([2, 3, 4])
		expect(tree.height(2)).toBe(3)
		expect(tree.height(4)).toBe(1)
	})
})
