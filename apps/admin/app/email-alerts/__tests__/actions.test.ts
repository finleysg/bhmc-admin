import { revalidatePath } from "next/cache"

import { updateEmailAlerts } from "../actions"

jest.mock("next/headers", () => ({
	cookies: () => Promise.resolve({ get: () => ({ value: "token-123" }) }),
}))
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }))
jest.mock("next/navigation", () => ({ redirect: jest.fn(), notFound: jest.fn() }))

const respond = (status: number, body: unknown) =>
	Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response)

const form = (...alerts: string[]) => {
	const data = new FormData()
	for (const alert of alerts) data.append("alerts", alert)
	return data
}

describe("updateEmailAlerts", () => {
	let fetchMock: jest.Mock

	beforeEach(() => {
		process.env.API_URL = "http://api.test"
		fetchMock = jest.fn()
		global.fetch = fetchMock
		jest.mocked(revalidatePath).mockClear()
	})

	it.each([[["play-readiness", "cash-not-delivered"]], [[]]])(
		"sends exactly the ticked alerts: %j",
		async (alerts) => {
			fetchMock.mockReturnValueOnce(respond(200, []))

			const result = await updateEmailAlerts({ status: "idle" }, form(...alerts))

			expect(result).toEqual({ status: "success", message: "Email alerts saved" })
			expect(fetchMock).toHaveBeenCalledWith(
				"http://api.test/alerts/subscriptions",
				expect.objectContaining({ method: "PUT", body: JSON.stringify({ alerts }) }),
			)
			expect(revalidatePath).toHaveBeenCalledWith("/email-alerts")
		},
	)

	it("returns the API's message when it refuses", async () => {
		fetchMock.mockReturnValueOnce(respond(400, { message: "alerts must be a list" }))

		const result = await updateEmailAlerts({ status: "idle" }, form("nope"))

		expect(result).toEqual({ status: "error", message: "alerts must be a list" })
		expect(revalidatePath).not.toHaveBeenCalled()
	})
})
