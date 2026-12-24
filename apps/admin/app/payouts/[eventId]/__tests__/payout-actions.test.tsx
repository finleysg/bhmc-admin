import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import type { PayoutGroup } from "@repo/domain/types"

import { useAuth } from "../../../../lib/auth-context"
import { reversePayouts, settlePayouts, snoozePayouts } from "../actions"
import { ReverseButton, SettleButton, SnoozeButton } from "../components/payout-actions"

jest.mock("../../../../lib/auth-context", () => ({ useAuth: jest.fn() }))
jest.mock("../actions", () => ({
	settlePayouts: jest.fn(),
	reversePayouts: jest.fn(),
	snoozePayouts: jest.fn(),
}))

const asUser = (isSuperuser: boolean) =>
	jest.mocked(useAuth).mockReturnValue({ user: { isSuperuser } } as ReturnType<typeof useAuth>)

const group: PayoutGroup = {
	method: "Credit",
	status: "Confirmed",
	total: 30,
	readyTotal: 20,
	settled: null,
	remindOn: null,
	players: [
		{ playerId: 1, playerName: "A", amount: 20, status: "Confirmed" },
		{ playerId: 2, playerName: "B", amount: 10, status: "Posted" },
	],
}

describe("payout actions", () => {
	beforeEach(() => jest.clearAllMocks())

	it("marks payouts only after confirming, with the amount still owed", async () => {
		asUser(false)
		jest.mocked(settlePayouts).mockResolvedValue({ status: "success", message: "Done" })
		render(<SettleButton eventId={7} group={group} />)

		await userEvent.click(screen.getByRole("button", { name: "Mark posted" }))
		expect(settlePayouts).not.toHaveBeenCalled()
		expect(screen.getByText("Has $20.00 of credit been posted?")).toBeInTheDocument()

		await userEvent.click(screen.getByRole("button", { name: "Mark posted" }))
		expect(settlePayouts).toHaveBeenCalledWith(7, "Credit", true)
	})

	it("lets a superuser, and no one else, skip the emails", async () => {
		jest.mocked(settlePayouts).mockResolvedValue({ status: "success", message: "Done" })
		asUser(false)
		const { unmount } = render(<SettleButton eventId={7} group={group} />)
		await userEvent.click(screen.getByRole("button", { name: "Mark posted" }))
		expect(screen.queryByRole("checkbox")).not.toBeInTheDocument()
		unmount()

		asUser(true)
		render(<SettleButton eventId={7} group={group} />)
		await userEvent.click(screen.getByRole("button", { name: "Mark posted" }))
		await userEvent.click(screen.getByRole("checkbox", { name: /Don't email/ }))
		await userEvent.click(screen.getByRole("button", { name: "Mark posted" }))
		expect(settlePayouts).toHaveBeenCalledWith(7, "Credit", false)
	})

	it("puts reminders off for a week unless told otherwise", async () => {
		jest.mocked(snoozePayouts).mockResolvedValue({ status: "success", message: "Done" })
		render(<SnoozeButton eventId={7} method="Cash" />)
		await userEvent.click(screen.getByRole("button", { name: "Remind later" }))
		await userEvent.click(screen.getByRole("button", { name: "Remind later" }))
		expect(snoozePayouts).toHaveBeenCalledWith(7, "Cash", 7)
	})

	it("offers Reverse to superusers only, and needs a reason", async () => {
		asUser(false)
		const { unmount } = render(<ReverseButton eventId={7} method="Cash" />)
		expect(screen.queryByRole("button")).not.toBeInTheDocument()
		unmount()

		asUser(true)
		jest.mocked(reversePayouts).mockResolvedValue({ status: "success", message: "Done" })
		render(<ReverseButton eventId={7} method="Cash" />)
		await userEvent.click(screen.getByRole("button", { name: "Reverse" }))
		expect(screen.getByRole("button", { name: "Reverse" })).toBeDisabled()
		await userEvent.type(screen.getByLabelText("Reason"), "Wrong event")
		await userEvent.click(screen.getByRole("button", { name: "Reverse" }))
		expect(reversePayouts).toHaveBeenCalledWith(7, "Cash", "Wrong event")
	})
})
