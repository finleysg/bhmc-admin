import { apiRequest } from "../../../../../lib/server-api"

import { recordDirectPayment, voidDirectPayment } from "../actions"

jest.mock("../../../../../lib/server-api", () => ({ apiRequest: jest.fn() }))
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }))

const form = (values: Record<string, string>) => {
	const data = new FormData()
	for (const [k, v] of Object.entries(values)) data.set(k, v)
	return data
}
const idle = { status: "idle" } as const

describe("direct payment actions", () => {
	beforeEach(() => {
		jest.clearAllMocks()
		jest.mocked(apiRequest).mockResolvedValue({ ok: true, data: undefined })
	})

	it("records an amount in the admin's own words", async () => {
		const result = await recordDirectPayment(
			7,
			idle,
			form({
				method: "Venmo",
				amount: "12.50",
				paidBy: " Pat Lee ",
				note: " Entry and skins for three ",
			}),
		)
		expect(result).toEqual({ status: "success", message: "$12.50 (Venmo) recorded" })
		expect(apiRequest).toHaveBeenCalledWith("/events/7/direct-payments", "POST", {
			method: "Venmo",
			amount: 12.5,
			paidBy: "Pat Lee",
			note: "Entry and skins for three",
		})
	})

	it("needs a method, an amount in cents, who paid, and what it was for", async () => {
		const result = await recordDirectPayment(7, idle, form({ amount: "1.005", note: "x" }))
		expect(Object.keys(result.fieldErrors ?? {}).sort()).toEqual([
			"amount",
			"method",
			"note",
			"paidBy",
		])
		expect(apiRequest).not.toHaveBeenCalled()
	})

	it("voids only with a reason", async () => {
		expect((await voidDirectPayment(7, 3, idle, form({ reason: " " }))).status).toBe("error")
		expect(apiRequest).not.toHaveBeenCalled()
		await voidDirectPayment(7, 3, idle, form({ reason: "Counted twice" }))
		expect(apiRequest).toHaveBeenCalledWith("/events/7/direct-payments/3/void", "POST", {
			reason: "Counted twice",
		})
	})
})
