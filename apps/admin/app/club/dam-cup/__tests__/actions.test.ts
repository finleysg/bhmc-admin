import { revalidatePath } from "next/cache"

import { deleteDamCup, saveDamCup } from "../actions"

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
const valid = { season: "2026", goodGuys: "26.5", badGuys: "37.5", site: " Edinburgh USA " }

describe("Dam Cup actions", () => {
	let fetchMock: jest.Mock

	beforeEach(() => {
		process.env.API_URL = "http://api.test"
		fetchMock = jest.fn()
		global.fetch = fetchMock
		jest.mocked(revalidatePath).mockClear()
	})

	it("adds a result with numbers and a trimmed site", async () => {
		fetchMock.mockReturnValueOnce(respond(201, {}))

		const result = await saveDamCup(null, idle, form(valid))

		expect(result).toEqual({ status: "success", message: "Result added" })
		expect(fetchMock).toHaveBeenCalledWith(
			"http://api.test/dam-cup",
			expect.objectContaining({
				method: "POST",
				body: JSON.stringify({
					season: 2026,
					goodGuys: 26.5,
					badGuys: 37.5,
					site: "Edinburgh USA",
				}),
			}),
		)
		expect(revalidatePath).toHaveBeenCalledWith("/club/dam-cup")
	})

	it("changes an existing result", async () => {
		fetchMock.mockReturnValueOnce(respond(200, {}))

		await saveDamCup(7, idle, form(valid))

		expect(fetchMock).toHaveBeenCalledWith(
			"http://api.test/dam-cup/7",
			expect.objectContaining({ method: "PATCH" }),
		)
	})

	it("treats blank points as missing, not zero, and names each bad field", async () => {
		const result = await saveDamCup(
			null,
			idle,
			form({ season: "", goodGuys: "", badGuys: "30.25", site: "" }),
		)

		expect(result).toMatchObject({
			status: "error",
			fieldErrors: {
				season: "Enter a season",
				goodGuys: "Enter the points",
				badGuys: "Use whole or half points",
				site: "Enter the site",
			},
		})
		expect(fetchMock).not.toHaveBeenCalled()
	})

	it("returns the API's message when it refuses the result", async () => {
		fetchMock.mockReturnValueOnce(respond(409, { message: "2026 already has a Dam Cup result" }))

		const result = await saveDamCup(null, idle, form(valid))

		expect(result).toEqual({ status: "error", message: "2026 already has a Dam Cup result" })
		expect(revalidatePath).not.toHaveBeenCalled()
	})

	it("deletes a result", async () => {
		fetchMock.mockReturnValueOnce(Promise.resolve({ ok: true, status: 204 } as Response))

		expect(await deleteDamCup(7)).toEqual({ status: "success", message: "Result deleted" })
	})
})
