import { revalidatePath } from "next/cache"

import { createPolicy, updatePolicy } from "../actions"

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

describe("policy actions", () => {
	let fetchMock: jest.Mock

	beforeEach(() => {
		process.env.API_URL = "http://api.test"
		fetchMock = jest.fn()
		global.fetch = fetchMock
		jest.mocked(revalidatePath).mockClear()
	})

	it("adds a policy and opens its page", async () => {
		fetchMock.mockReturnValueOnce(respond(201, { id: 58 }))

		await expect(
			createPolicy(idle, form({ policyType: "R", title: "OB", description: "White stakes" })),
		).rejects.toThrow("redirect:/club/policies/58")
		expect(revalidatePath).toHaveBeenCalledWith("/club/policies")
	})

	it("saves a change and stays on the page", async () => {
		fetchMock.mockReturnValueOnce(respond(200, {}))

		const result = await updatePolicy(
			4,
			idle,
			form({ policyType: "R", title: "OB", description: "White stakes" }),
		)

		expect(result).toEqual({ status: "success", message: "Policy saved" })
		expect(fetchMock).toHaveBeenCalledWith(
			"http://api.test/policies/4",
			expect.objectContaining({ method: "PATCH" }),
		)
	})

	it("asks for the text and a known tab", async () => {
		const result = await createPolicy(
			idle,
			form({ policyType: "Z", title: "OB", description: "  " }),
		)

		expect(result).toMatchObject({
			fieldErrors: { policyType: "Choose where it appears", description: "Write the policy" },
		})
		expect(fetchMock).not.toHaveBeenCalled()
	})

	it("stays on the form with the API's message when it refuses", async () => {
		fetchMock.mockReturnValueOnce(respond(400, { message: "title: Too big" }))

		const result = await createPolicy(
			idle,
			form({ policyType: "R", title: "OB", description: "White stakes" }),
		)

		expect(result).toEqual({ status: "error", message: "title: Too big" })
	})
})
