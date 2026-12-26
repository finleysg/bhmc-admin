import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import type { EventPayouts } from "@repo/domain/types"

import { apiGet } from "../../../../lib/server-api"

import EventPayoutsPage from "../page"

jest.mock("../../../../lib/server-api", () => ({ apiGet: jest.fn() }))
// The buttons have their own tests.
jest.mock("../components/payout-actions", () => ({
	SettleButton: () => null,
	SnoozeButton: () => null,
	ReverseButton: () => null,
}))

const event: EventPayouts = {
	eventId: 7,
	eventName: "Weeknight",
	startDate: "2026-06-10",
	warnings: [],
	groups: [
		{
			method: "Credit",
			status: "Confirmed",
			total: 30,
			readyTotal: 30,
			settled: null,
			remindOn: null,
			players: [
				{ playerId: 1, playerName: "Player A", amount: 20, status: "Confirmed" },
				{ playerId: 2, playerName: "Player B", amount: 10, status: "Confirmed" },
			],
		},
	],
}

describe("event payouts page", () => {
	it("keeps the players collapsed, under the total, until expanded", async () => {
		jest.mocked(apiGet).mockResolvedValue(event)
		render(await EventPayoutsPage({ params: Promise.resolve({ eventId: "7" }) }))

		expect(screen.getByText(/Pro shop credit: \$30\.00/)).toBeVisible()
		expect(screen.getByText("Player A")).not.toBeVisible()

		await userEvent.click(screen.getByText("2 players"))
		expect(screen.getByText("Player A")).toBeVisible()
		expect(screen.getByText("Player B")).toBeVisible()
	})
})
