import { redirect } from "next/navigation"

import { addPlayers } from "../actions"

jest.mock("next/headers", () => ({
	cookies: () => Promise.resolve({ get: () => ({ value: "token-123" }) }),
}))
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }))
jest.mock("next/navigation", () => ({ redirect: jest.fn(), notFound: jest.fn() }))

const respond = (status: number, body?: unknown) =>
	Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response)

const form = (values: [string, string][]) => {
	const data = new FormData()
	for (const [key, value] of values) data.append(key, value)
	return data
}

const idle = { status: "idle" } as const

describe("addPlayers", () => {
	let fetchMock: jest.Mock

	beforeEach(() => {
		fetchMock = jest.fn()
		global.fetch = fetchMock
		jest.mocked(redirect).mockClear()
	})

	const body = () =>
		JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string)

	it("sends each player's fees, the start, and the payment choice, then opens the new group", async () => {
		fetchMock.mockReturnValue(respond(201, { registrationId: 60, paymentId: 9 }))

		await addPlayers(
			7,
			true,
			idle,
			form([
				["playerId", "11"],
				["playerId", "12"],
				["fee-11", "1"],
				["fee-11", "2"],
				["fee-12", "1"],
				["start", "19:5"],
				["payment", "request"],
				["expiresHours", "48"],
				["notes", "  Guests "],
			]),
		)

		expect(body()).toEqual({
			players: [
				{ playerId: 11, feeIds: [1, 2] },
				{ playerId: 12, feeIds: [1] },
			],
			start: { holeId: 19, startingOrder: 5 },
			payment: "request",
			expiresHours: 48,
			notes: "Guests",
		})
		expect(redirect).toHaveBeenCalledWith("/events/7/players/60")
	})

	it("waives payment when the club covers it, with no start where players don't choose", async () => {
		fetchMock.mockReturnValue(respond(201, { registrationId: 60, paymentId: 9 }))

		await addPlayers(
			7,
			false,
			idle,
			form([
				["playerId", "11"],
				["payment", "waived"],
			]),
		)

		expect(body()).toEqual({
			players: [{ playerId: 11, feeIds: [] }],
			payment: "waived",
			expiresHours: 24,
			notes: null,
		})
	})

	it("sends how the fees were paid, and asks when it is missing", async () => {
		fetchMock.mockReturnValue(respond(201, { registrationId: 60, paymentId: 9 }))
		const paid: [string, string][] = [
			["playerId", "11"],
			["payment", "paid"],
		]

		const result = await addPlayers(7, false, idle, form(paid))
		expect(result.fieldErrors).toEqual({ paidBy: "Choose how they were paid" })
		expect(fetchMock).not.toHaveBeenCalled()

		await addPlayers(7, false, idle, form([...paid, ["paidBy", "Venmo"]]))
		expect(body()).toMatchObject({ payment: "paid", paidBy: "Venmo" })
	})

	it("asks for a start where players choose one, calling nothing", async () => {
		const result = await addPlayers(
			7,
			true,
			idle,
			form([
				["playerId", "11"],
				["payment", "waived"],
			]),
		)

		expect(result.fieldErrors).toEqual({ start: "Choose a start" })
		expect(fetchMock).not.toHaveBeenCalled()
	})

	it("shows the API's refusal", async () => {
		fetchMock.mockReturnValue(
			respond(409, { message: "Ann Lee is already registered for this event" }),
		)

		const result = await addPlayers(
			7,
			false,
			idle,
			form([
				["playerId", "11"],
				["payment", "waived"],
			]),
		)

		expect(result).toEqual({
			status: "error",
			message: "Ann Lee is already registered for this event",
		})
		expect(redirect).not.toHaveBeenCalled()
	})
})
