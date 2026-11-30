import { createFeeType, updateFeeType } from "../actions"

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

describe("fee type actions", () => {
	let fetchMock: jest.Mock

	beforeEach(() => {
		process.env.API_URL = "http://api.test"
		fetchMock = jest.fn()
		global.fetch = fetchMock
	})

	it("adds a fee type and opens its page", async () => {
		fetchMock.mockReturnValueOnce(respond(201, { id: 22 }))

		await expect(
			createFeeType(
				idle,
				form({ name: " Deuce Pot ", code: "DP", payout: "Credit", restriction: "None" }),
			),
		).rejects.toThrow("redirect:/events/fee-types/22")
		expect(fetchMock).toHaveBeenCalledWith(
			"http://api.test/fee-types",
			expect.objectContaining({
				method: "POST",
				body: JSON.stringify({
					name: "Deuce Pot",
					code: "DP",
					payout: "Credit",
					restriction: "None",
				}),
			}),
		)
	})

	it("names each bad field without calling the API", async () => {
		const result = await updateFeeType(
			3,
			idle,
			form({ name: "", code: "TOOLONG", payout: "Gold", restriction: "None" }),
		)

		expect(result).toMatchObject({
			status: "error",
			fieldErrors: {
				name: "Enter a name",
				code: "Use at most 3 characters",
				payout: "Choose a payout type",
			},
		})
		expect(fetchMock).not.toHaveBeenCalled()
	})
})
