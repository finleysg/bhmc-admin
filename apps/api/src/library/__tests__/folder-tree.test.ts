import { FolderTree, type TreeFolder } from "../folder-tree"

const folder = (
	id: number,
	parentId: number | null,
	restricted = false,
	memberIds: number[] = [],
): TreeFolder => ({ id, name: `F${id}`, parentId, restricted, memberIds })

const ALICE = 1
const BOB = 2

// 1 Minutes
// 2 Executive (restricted: Alice, Bob)
//   3 Personnel (restricted: Bob)
//     4 Reviews
// 5 Orphan, whose parent 99 is in Trash
const folders = [
	folder(1, null),
	folder(2, null, true, [ALICE, BOB]),
	folder(3, 2, true, [BOB]),
	folder(4, 3),
	folder(5, 99),
]

describe("FolderTree visibility", () => {
	it("hides a restricted folder, and everything below it, from non-members", () => {
		const tree = new FolderTree(folders, 3, false)
		expect([...tree.visible]).toEqual([1])
	})

	it("requires membership of every restricted ancestor (the intersection rule)", () => {
		expect([...new FolderTree(folders, ALICE, false).visible].sort()).toEqual([1, 2])
		expect([...new FolderTree(folders, BOB, false).visible].sort()).toEqual([1, 2, 3, 4])
	})

	it("lets a member of a nested list who is missing from an outer list see neither", () => {
		const tree = new FolderTree(
			[folder(1, null, true, [ALICE]), folder(2, 1, true, [BOB])],
			BOB,
			false,
		)
		expect(tree.visible.size).toBe(0)
	})

	it("shows document admins every live folder", () => {
		expect([...new FolderTree(folders, 3, true).visible].sort()).toEqual([1, 2, 3, 4])
	})

	it("hides folders whose parent is in Trash, and always shows the root", () => {
		const tree = new FolderTree(folders, ALICE, true)
		expect(tree.canSee(5)).toBe(false)
		expect(tree.canSee(null)).toBe(true)
	})
})

describe("FolderTree shape", () => {
	const tree = new FolderTree(folders, BOB, false)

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
