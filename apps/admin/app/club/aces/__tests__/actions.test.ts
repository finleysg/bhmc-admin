import { saveAce } from "../actions"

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

describe("saveAce", () => {
	let fetchMock: jest.Mock

	beforeEach(() => {
		process.env.API_URL = "http://api.test"
		fetchMock = jest.fn()
		global.fetch = fetchMock
	})

	it("sends a blank date as null", async () => {
		fetchMock.mockReturnValueOnce(respond(201, {}))

		await saveAce(
			null,
			idle,
			form({ season: "2026", holeName: "East 7", playerId: "12", shotDate: "" }),
		)

		expect(fetchMock).toHaveBeenCalledWith(
			"http://api.test/aces",
			expect.objectContaining({
				body: JSON.stringify({ season: 2026, holeName: "East 7", playerId: 12, shotDate: null }),
			}),
		)
	})

	it("asks for a player when none is chosen", async () => {
		const result = await saveAce(
			null,
			idle,
			form({ season: "2026", holeName: "East 7", playerId: "", shotDate: "2026-06-17" }),
		)

		expect(result).toMatchObject({ status: "error", fieldErrors: { playerId: "Choose a player" } })
		expect(fetchMock).not.toHaveBeenCalled()
	})
})
