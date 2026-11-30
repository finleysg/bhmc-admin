import { revalidatePath } from "next/cache"

import { createAce, deleteAce, updateAce } from "../actions"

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

const form = (fields: Record<string, string>) => {
	const data = new FormData()
	for (const [k, v] of Object.entries(fields)) data.set(k, v)
	return data
}

const idle = { status: "idle" } as const
const valid = { season: "2026", holeName: "East 7", playerId: "12", shotDate: "" }

describe("ace actions", () => {
	let fetchMock: jest.Mock

	beforeEach(() => {
		process.env.API_URL = "http://api.test"
		fetchMock = jest.fn()
		global.fetch = fetchMock
		jest.mocked(revalidatePath).mockClear()
	})

	it("records an ace, sending a blank date as null, and opens its page", async () => {
		fetchMock.mockReturnValueOnce(respond(201, { id: 42 }))

		await expect(createAce(idle, form(valid))).rejects.toThrow("redirect:/club/aces/42")
		expect(fetchMock).toHaveBeenCalledWith(
			"http://api.test/aces",
			expect.objectContaining({
				method: "POST",
				body: JSON.stringify({ season: 2026, holeName: "East 7", playerId: 12, shotDate: null }),
			}),
		)
	})

	it("asks for a player when none is chosen", async () => {
		const result = await createAce(idle, form({ ...valid, playerId: "" }))

		expect(result).toMatchObject({ status: "error", fieldErrors: { playerId: "Choose a player" } })
		expect(fetchMock).not.toHaveBeenCalled()
	})

	it("saves a change and stays on the page", async () => {
		fetchMock.mockReturnValueOnce(respond(200, {}))

		const result = await updateAce(42, idle, form(valid))

		expect(result).toEqual({ status: "success", message: "Ace saved" })
		expect(fetchMock).toHaveBeenCalledWith(
			"http://api.test/aces/42",
			expect.objectContaining({ method: "PATCH" }),
		)
	})

	it("deletes an ace and returns to the list it came from", async () => {
		fetchMock.mockReturnValueOnce(Promise.resolve({ ok: true, status: 204 } as Response))

		await expect(deleteAce(42, "/club/aces?season=2026")).rejects.toThrow(
			"redirect:/club/aces?season=2026",
		)
	})
})
