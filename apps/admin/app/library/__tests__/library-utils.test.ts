import type { LibraryFolderNode } from "@repo/domain/types"

import { folderLabel, folderMoveTargets, isRestricted, widensAccess } from "../library-utils"

const folder = (id: number, parentId: number | null, restricted = false): LibraryFolderNode => ({
	id,
	name: `F${id}`,
	parentId,
	restricted,
})

// 1 > 2 > 3 > 4 (four levels), 5 (restricted) > 6, and 7 at the top.
const folders = [
	folder(1, null),
	folder(2, 1),
	folder(3, 2),
	folder(4, 3),
	folder(5, null, true),
	folder(6, 5),
	folder(7, null),
]

describe("library-utils", () => {
	it("knows a folder is restricted when it or a folder above it is", () => {
		expect(isRestricted(folders, 5)).toBe(true)
		expect(isRestricted(folders, 6)).toBe(true)
		expect(isRestricted(folders, 7)).toBe(false)
		expect(isRestricted(folders, null)).toBe(false)
	})

	it("labels a folder by its path", () => {
		expect(folderLabel(folders, 3)).toBe("F1 / F2 / F3")
		expect(folderLabel(folders, null)).toBe("Library")
	})

	it("offers move targets that stay within four levels and outside the folder itself", () => {
		// 2 spans three levels (2 > 3 > 4), so it can only go under a top-level folder.
		expect(folderMoveTargets(folders, 2)).toEqual([null, 1, 5, 7])
	})

	it("warns when a move leaves a restricted folder", () => {
		expect(widensAccess(folders, 6, 7)).toBe(true)
		expect(widensAccess(folders, 6, 5)).toBe(false)
		expect(widensAccess(folders, 7, 6)).toBe(false)
	})
})
