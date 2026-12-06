import { revalidatePath } from "next/cache"

import { dropPlayers, movePlayers, replacePlayer, swapPlayers, updateNotes } from "../actions"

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

describe("player management actions", () => {
	let fetchMock: jest.Mock

	beforeEach(() => {
		fetchMock = jest.fn()
		global.fetch = fetchMock
		jest.mocked(revalidatePath).mockClear()
	})

	const call = (n = 0) => fetchMock.mock.calls[n] as [string, RequestInit]
	const body = (n = 0) => JSON.parse(call(n)[1].body as string) as unknown

	it("drops the chosen players with the chosen refunds, and says what was refunded", async () => {
		fetchMock.mockReturnValue(
			respond(201, { droppedCount: 2, refunds: [{ paymentId: 1, amount: 15 }] }),
		)

		const result = await dropPlayers(
			7,
			51,
			idle,
			form([
				["slotId", "300"],
				["slotId", "301"],
				["refundFeeId", "900"],
			]),
		)

		expect(call()[0]).toMatch(/\/events\/7\/groups\/51\/drop$/)
		expect(body()).toEqual({ slotIds: [300, 301], refundFeeIds: [900] })
		expect(result).toMatchObject({
			status: "success",
			message: "Dropped 2 players, refunded $15.00",
		})
		expect(revalidatePath).toHaveBeenCalledWith("/events/7/players", "layout")
	})

	it("asks for a player before dropping, calling nothing", async () => {
		const result = await dropPlayers(7, 51, idle, form([]))

		expect(result).toEqual({
			status: "error",
			fieldErrors: { slotId: "Choose at least one player" },
		})
		expect(fetchMock).not.toHaveBeenCalled()
	})

	it("moves to the chosen start and returns the group the players are in", async () => {
		fetchMock.mockReturnValue(respond(201, { movedCount: 1, registrationId: 60 }))

		const result = await movePlayers(
			7,
			51,
			idle,
			form([
				["slotId", "300"],
				["start", "19:5"],
			]),
		)

		expect(body()).toEqual({ slotIds: [300], holeId: 19, startingOrder: 5 })
		expect(result).toMatchObject({ status: "success", registrationId: 60 })
	})

	it("asks for a start before moving", async () => {
		const result = await movePlayers(7, 51, idle, form([["slotId", "300"]]))

		expect(result.fieldErrors).toEqual({ start: "Choose a start" })
		expect(fetchMock).not.toHaveBeenCalled()
	})

	it("replaces a player, noting a greens fee difference", async () => {
		fetchMock.mockReturnValue(respond(201, { slotId: 300, greenFeeDifference: 10 }))

		const result = await replacePlayer(
			7,
			51,
			idle,
			form([
				["slotId", "300"],
				["playerId", "227"],
			]),
		)

		expect(body()).toEqual({ slotId: 300, playerId: 227 })
		expect(result.message).toBe("Player replaced. Greens fee difference: $10.00 (not charged)")
	})

	it("asks for the replacement", async () => {
		const result = await replacePlayer(7, 51, idle, form([["slotId", "300"]]))

		expect(result.fieldErrors).toEqual({ playerId: "Choose the replacement" })
	})

	it("swaps with a player of another group, reporting the API's refusal", async () => {
		fetchMock.mockReturnValue(respond(400, { message: "Both players are in the same group" }))

		const result = await swapPlayers(
			7,
			51,
			idle,
			form([
				["slotId", "300"],
				["otherSlotId", "301"],
			]),
		)

		expect(call()[0]).toMatch(/\/events\/7\/swap$/)
		expect(body()).toEqual({ slotAId: 300, slotBId: 301 })
		expect(result).toEqual({ status: "error", message: "Both players are in the same group" })
		expect(revalidatePath).not.toHaveBeenCalled()
	})

	it("saves notes, and clears them when blank", async () => {
		fetchMock.mockReturnValue(respond(200, { registrationId: 51, notes: null }))

		const result = await updateNotes(7, 51, idle, form([["notes", "   "]]))

		expect(call()[1]).toMatchObject({ method: "PUT" })
		expect(body()).toEqual({ notes: null })
		expect(result).toEqual({ status: "success", message: "Notes cleared" })
	})
})
