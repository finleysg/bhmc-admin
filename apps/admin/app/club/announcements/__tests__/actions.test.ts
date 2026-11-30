import { revalidatePath } from "next/cache"

import { createAnnouncement, deleteAnnouncement, updateAnnouncement } from "../actions"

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

const form = (fields: Record<string, string | string[]>) => {
	const data = new FormData()
	for (const [k, v] of Object.entries(fields)) {
		for (const value of Array.isArray(v) ? v : [v]) data.append(k, value)
	}
	return data
}

const idle = { status: "idle" } as const

// Club time is Central: 9:00 AM CDT on April 1 is 14:00 UTC.
const fields = {
	title: "Season opener",
	text: "Sign up **now**.",
	starts: "2027-04-01T09:00",
	expires: "2027-04-15T09:00",
	visibility: "A",
	eventId: "",
	documentIds: ["4", "9"],
}

const sentBody = (fetchMock: jest.Mock) =>
	JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string) as unknown

describe("announcement actions", () => {
	let fetchMock: jest.Mock

	beforeEach(() => {
		process.env.API_URL = "http://api.test"
		fetchMock = jest.fn()
		global.fetch = fetchMock
		jest.mocked(revalidatePath).mockClear()
	})

	it("adds an announcement in club time and opens its page", async () => {
		fetchMock.mockReturnValueOnce(respond(201, { id: 77 }))

		await expect(createAnnouncement(idle, form(fields))).rejects.toThrow(
			"redirect:/club/announcements/77",
		)
		expect(sentBody(fetchMock)).toEqual({
			title: "Season opener",
			text: "Sign up **now**.",
			starts: "2027-04-01T14:00:00.000Z",
			expires: "2027-04-15T14:00:00.000Z",
			visibility: "A",
			eventId: null,
			documentIds: [4, 9],
		})
	})

	it("saves a change, with its event and no documents, and stays on the page", async () => {
		fetchMock.mockReturnValueOnce(respond(200, {}))

		const result = await updateAnnouncement(
			5,
			idle,
			form({ ...fields, eventId: "12", documentIds: [] }),
		)

		expect(result).toEqual({ status: "success", message: "Announcement saved" })
		expect(fetchMock).toHaveBeenCalledWith(
			"http://api.test/announcements/5",
			expect.objectContaining({ method: "PATCH" }),
		)
		expect(sentBody(fetchMock)).toMatchObject({ eventId: 12, documentIds: [] })
		expect(revalidatePath).toHaveBeenCalledWith("/club/announcements", "layout")
	})

	it("asks for the text, both times, and a stop after the start", async () => {
		const missing = await createAnnouncement(
			idle,
			form({ ...fields, text: " ", starts: "", expires: "" }),
		)
		const backwards = await createAnnouncement(
			idle,
			form({ ...fields, expires: "2027-03-01T09:00" }),
		)

		expect(missing).toMatchObject({
			fieldErrors: {
				text: "Write the announcement",
				starts: "Choose when it starts showing",
				expires: "Choose when it stops showing",
			},
		})
		expect(backwards).toMatchObject({ fieldErrors: { expires: "Must be after it starts" } })
		expect(fetchMock).not.toHaveBeenCalled()
	})

	it("deletes and returns to the list it came from", async () => {
		fetchMock.mockReturnValueOnce(respond(204, null))

		await expect(deleteAnnouncement(5, "/club/announcements?status=expired")).rejects.toThrow(
			"redirect:/club/announcements?status=expired",
		)
	})
})
