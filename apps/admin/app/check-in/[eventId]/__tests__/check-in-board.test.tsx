import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import type { CheckInFee, CheckInGroup, CheckInPlayer } from "@repo/domain/types"

import { recordCash, undoCash } from "../actions"
import { CheckInBoard } from "../components/check-in-board"

jest.mock("../actions", () => ({ recordCash: jest.fn(), undoCash: jest.fn() }))

const fee = (
	eventFeeId: number,
	name: string,
	amount: number,
	state: CheckInFee["state"],
	overrides: Partial<CheckInFee> = {},
): CheckInFee => ({ eventFeeId, name, amount, state, teammates: [], paidBy: null, ...overrides })

const player = (playerName: string, overrides: Partial<CheckInPlayer> = {}): CheckInPlayer => ({
	playerId: playerName.length,
	playerName,
	slotId: 11,
	fees: [fee(1, "Event Fee", 5, "paid"), fee(2, "Skins", 10, "none")],
	cash: [],
	...overrides,
})

const group = (start: string, players: CheckInPlayer[]): CheckInGroup => ({
	key: start,
	start,
	courseName: "East",
	onTeeSheet: true,
	players,
})

const ann = player("Ann Owes", {
	fees: [fee(1, "Event Fee", 5, "owed"), fee(2, "Skins", 10, "none")],
})

describe("CheckInBoard", () => {
	beforeEach(() => {
		jest.clearAllMocks()
		jest.mocked(recordCash).mockResolvedValue({ status: "success", message: "ok" })
		jest.mocked(undoCash).mockResolvedValue({ status: "success", message: "ok" })
	})

	it("starts with what is owed, adds skins, and records the total", async () => {
		render(<CheckInBoard eventId={7} groups={[group("8:00 AM", [ann])]} />)

		expect(screen.getByText("1 to see")).toBeInTheDocument()
		expect(screen.getByText("1 without skins")).toBeInTheDocument()
		expect(screen.getByRole("button", { name: "Record $5.00 cash" })).toBeInTheDocument()
		await userEvent.click(screen.getByRole("checkbox", { name: /Skins/ }))
		await userEvent.click(screen.getByRole("button", { name: "Record $15.00 cash" }))

		expect(recordCash).toHaveBeenCalledWith(7, 11, { eventFeeIds: [1, 2], amount: 15 })
	})

	it("narrows to a player's group, or to groups with someone to see", async () => {
		const groups = [group("8:00 AM", [ann]), group("8:09 AM", [player("Bob Paid")])]
		render(<CheckInBoard eventId={7} groups={groups} />)

		await userEvent.click(screen.getByRole("checkbox", { name: /Only groups/ }))
		expect(screen.queryByText("8:09 AM")).not.toBeInTheDocument()
		await userEvent.click(screen.getByRole("checkbox", { name: /Only groups/ }))
		await userEvent.type(screen.getByRole("searchbox"), "bob")
		expect(screen.queryByText("8:00 AM")).not.toBeInTheDocument()
		expect(screen.getByText("8:09 AM")).toBeInTheDocument()
	})

	it("lists paid fees read-only, saying who paid for the team", () => {
		const skins = { teammates: ["Ann Lee"] }
		const bob = player("Bob Lee", {
			fees: [
				fee(1, "Event Fee", 5, "paid"),
				fee(2, "Team Skins", 40, "paid", { ...skins, paidBy: "Ann Lee" }),
			],
		})
		render(<CheckInBoard eventId={7} groups={[group("8:00 AM", [bob])]} />)
		expect(screen.getByText("Paid")).toBeInTheDocument()
		expect(screen.getByText("Paid by Ann Lee")).toBeInTheDocument()
		expect(screen.getAllByRole("checkbox")).toHaveLength(1) // only the filter
	})

	it("counts teams, not players, without team skins", () => {
		const team = (name: string, mate: string) =>
			player(name, {
				playerId: name.charCodeAt(0),
				fees: [fee(2, "Team Skins", 40, "none", { teammates: [mate] })],
			})
		const players = [team("Ann", "Bob"), team("Bob", "Ann")]
		render(<CheckInBoard eventId={7} groups={[group("8:00 AM", players)]} />)
		expect(screen.getByText("1 team without skins")).toBeInTheDocument()
	})

	it("undoes cash only after a second tap", async () => {
		const cash = { paymentId: 9, amount: 15, requiredAmount: 5, fees: ["Event Fee", "Skins"] }
		const paid = player("Cy Cash", { cash: [cash] })
		render(<CheckInBoard eventId={7} groups={[group("8:00 AM", [paid])]} />)

		await userEvent.click(screen.getByRole("button", { name: "Undo" }))
		expect(undoCash).not.toHaveBeenCalled()
		expect(screen.getByText(/They stay registered and still owe \$5\.00\./)).toBeInTheDocument()
		await userEvent.click(screen.getByRole("button", { name: "Undo $15.00" }))
		expect(undoCash).toHaveBeenCalledWith(7, 9)
	})

	it("flags a player who is on the tee sheet but not registered", () => {
		const guest = player("Dee Guest", { slotId: null, fees: [] })
		render(<CheckInBoard eventId={7} groups={[group("8:00 AM", [guest])]} />)
		expect(screen.getByText(/not registered/)).toBeInTheDocument()
		expect(screen.queryByRole("button", { name: /Record/ })).not.toBeInTheDocument()
	})
})
