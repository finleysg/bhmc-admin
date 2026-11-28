import { revalidatePath } from "next/cache"

import {
	createFolder,
	deleteFile,
	mergeTag,
	moveFile,
	restoreTrashItem,
	setFileTags,
	setFolderAccess,
} from "../actions"

jest.mock("next/headers", () => ({
	cookies: () => Promise.resolve({ get: () => ({ value: "token-123" }) }),
}))
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }))
jest.mock("next/navigation", () => ({
	redirect: jest.fn((url: string) => {
		throw new Error(`redirect:${url}`)
	}),
	notFound: jest.fn(),
}))

const respond = (status: number, body: unknown) =>
	Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response)

const form = (entries: [string, string][]) => {
	const data = new FormData()
	for (const [k, v] of entries) data.append(k, v)
	return data
}

const idle = { status: "idle" } as const

describe("library actions", () => {
	let fetchMock: jest.Mock

	beforeEach(() => {
		process.env.API_URL = "http://api.test"
		fetchMock = jest.fn()
		global.fetch = fetchMock
		jest.mocked(revalidatePath).mockClear()
	})

	const sent = () => {
		const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
		return {
			url,
			method: init.method,
			body: init.body ? JSON.parse(init.body as string) : undefined,
		}
	}

	it("creates a folder under its parent and revalidates the library", async () => {
		fetchMock.mockReturnValueOnce(respond(201, {}))

		const result = await createFolder(4, idle, form([["name", "  Minutes  "]]))

		expect(result).toEqual({ status: "success", message: "Folder created" })
		expect(sent()).toEqual({
			url: "http://api.test/library/folders",
			method: "POST",
			body: { name: "Minutes", parentId: 4 },
		})
		expect(revalidatePath).toHaveBeenCalledWith("/library", "layout")
	})

	it("refuses a blank folder name without calling the API", async () => {
		const result = await createFolder(null, idle, form([["name", " "]]))

		expect(result).toEqual({ status: "error", message: "Enter a name" })
		expect(fetchMock).not.toHaveBeenCalled()
	})

	it("returns the API's message when a name is taken", async () => {
		fetchMock.mockReturnValueOnce(respond(409, { message: "A file named a.pdf is already here" }))

		const result = await moveFile(3, idle, form([["folderId", "root"]]))

		expect(sent().body).toEqual({ folderId: null })
		expect(result).toEqual({ status: "error", message: "A file named a.pdf is already here" })
		expect(revalidatePath).not.toHaveBeenCalled()
	})

	it("sends the chosen members when restricting a folder", async () => {
		fetchMock.mockReturnValueOnce(respond(200, {}))

		await setFolderAccess(
			5,
			idle,
			form([
				["restricted", "on"],
				["userIds", "7"],
				["userIds", "9"],
			]),
		)

		expect(sent()).toEqual({
			url: "http://api.test/library/folders/5/access",
			method: "PUT",
			body: { restricted: true, userIds: [7, 9] },
		})
	})

	it("drops the members when lifting a restriction", async () => {
		fetchMock.mockReturnValueOnce(respond(200, {}))

		await setFolderAccess(5, idle, form([["userIds", "7"]]))

		expect(sent().body).toEqual({ restricted: false, userIds: [] })
	})

	it("replaces a file's tags with the names in the form", async () => {
		fetchMock.mockReturnValueOnce(respond(200, []))

		await setFileTags(
			2,
			idle,
			form([
				["names", "minutes"],
				["names", " 2026 "],
			]),
		)

		expect(sent()).toEqual({
			url: "http://api.test/library/files/2/tags",
			method: "PUT",
			body: { names: ["minutes", "2026"] },
		})
	})

	it("won't merge a tag into itself", async () => {
		const result = await mergeTag(3, idle, form([["intoId", "3"]]))

		expect(result).toEqual({ status: "error", message: "Choose another tag" })
		expect(fetchMock).not.toHaveBeenCalled()
	})

	it("opens the file's folder after deleting it", async () => {
		fetchMock.mockReturnValueOnce(respond(204, null))

		await expect(deleteFile(8, 4)).rejects.toThrow("redirect:/library?folder=4")
		expect(sent()).toMatchObject({ url: "http://api.test/library/files/8", method: "DELETE" })
	})

	it("restores a Trash item in place, or into a chosen folder", async () => {
		fetchMock.mockReturnValue(respond(204, null))

		await restoreTrashItem("folder", 6, idle, form([]))
		await restoreTrashItem("file", 8, idle, form([["folderId", "4"]]))

		const bodies = fetchMock.mock.calls.map(([url, init]: [string, RequestInit]) => [
			url,
			JSON.parse(init.body as string),
		])
		expect(bodies).toEqual([
			["http://api.test/library/trash/folder/6/restore", {}],
			["http://api.test/library/trash/file/8/restore", { folderId: 4 }],
		])
	})
})
