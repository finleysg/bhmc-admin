import { revalidatePath } from "next/cache"

import { updateClubDocumentCode } from "../../documents/actions"
import { updatePageContent } from "../actions"

jest.mock("next/headers", () => ({
	cookies: () => Promise.resolve({ get: () => ({ value: "token-123" }) }),
}))
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }))

const respond = (status: number, body: unknown) =>
	Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response)

const form = (fields: Record<string, string>) => {
	const data = new FormData()
	for (const [k, v] of Object.entries(fields)) data.set(k, v)
	return data
}

const idle = { status: "idle" } as const

const sentBody = (fetchMock: jest.Mock) =>
	JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string) as unknown

describe("page content and club document code actions", () => {
	let fetchMock: jest.Mock

	beforeEach(() => {
		process.env.API_URL = "http://api.test"
		fetchMock = jest.fn()
		global.fetch = fetchMock
		jest.mocked(revalidatePath).mockClear()
	})

	it("saves page content and stays on the page", async () => {
		fetchMock.mockReturnValueOnce(respond(200, {}))

		const result = await updatePageContent(
			7,
			idle,
			form({ title: "Membership", content: "Join **today**." }),
		)

		expect(result).toEqual({ status: "success", message: "Page content saved" })
		expect(fetchMock).toHaveBeenCalledWith(
			"http://api.test/page-content/7",
			expect.objectContaining({ method: "PATCH" }),
		)
		expect(sentBody(fetchMock)).toEqual({ title: "Membership", content: "Join **today**." })
		expect(revalidatePath).toHaveBeenCalledWith("/club/page-content", "layout")
	})

	it("sends a blank title as no title", async () => {
		fetchMock.mockReturnValueOnce(respond(200, {}))

		await updatePageContent(7, idle, form({ title: "  ", content: "Text" }))

		expect(sentBody(fetchMock)).toEqual({ title: null, content: "Text" })
	})

	it("asks for the content", async () => {
		const result = await updatePageContent(7, idle, form({ title: "T", content: " " }))

		expect(result).toMatchObject({ fieldErrors: { content: "Write the content" } })
		expect(fetchMock).not.toHaveBeenCalled()
	})

	it("renames a club document code", async () => {
		fetchMock.mockReturnValueOnce(respond(200, {}))

		const result = await updateClubDocumentCode(
			"CUP",
			idle,
			form({ displayName: "Dam Cup Rules", location: "Dam Cup" }),
		)

		expect(result).toEqual({ status: "success", message: "Club document saved" })
		expect(fetchMock).toHaveBeenCalledWith(
			"http://api.test/club-document-codes/CUP",
			expect.objectContaining({ method: "PATCH" }),
		)
	})

	it("asks for a club document code's name and location", async () => {
		const result = await updateClubDocumentCode(
			"CUP",
			idle,
			form({ displayName: " ", location: "" }),
		)

		expect(result).toMatchObject({
			fieldErrors: { displayName: "Enter a name", location: "Enter a location" },
		})
		expect(fetchMock).not.toHaveBeenCalled()
	})
})
