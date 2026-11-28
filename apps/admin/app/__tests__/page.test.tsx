import { render, screen } from "@testing-library/react"

import type { DjangoUser } from "@repo/domain/types"

import { useAuth } from "../../lib/auth-context"
import Home from "../page"

jest.mock("../../lib/auth-context", () => ({ useAuth: jest.fn() }))

const user = (groups: string[], isSuperuser = false): DjangoUser => ({
	id: 1,
	email: "a@example.com",
	firstName: "A",
	lastName: "B",
	isActive: true,
	isStaff: false,
	isSuperuser,
	ghin: null,
	birthDate: null,
	playerId: 1,
	groups,
})

function renderAs(u: DjangoUser | null) {
	jest.mocked(useAuth).mockReturnValue({
		user: u,
		hasBoardAccess: u ? u.isSuperuser || u.groups.includes("Board") : false,
	} as ReturnType<typeof useAuth>)
	render(<Home />)
}

const cards = () => screen.queryAllByRole("heading", { level: 3 }).map((h) => h.textContent)

describe("dashboard", () => {
	it("shows only Sign In when signed out", () => {
		renderAs(null)
		expect(cards()).toEqual(["Sign In"])
	})

	it.each([
		[["Club Admin"], ["Club Administration"]],
		[["Event Admin"], ["Event Administration"]],
		[["Board"], ["Document Library"]],
		[
			["Board", "Club Admin"],
			["Club Administration", "Document Library"],
		],
	])("shows one card per role for %j", (groups, expected) => {
		renderAs(user(groups))
		expect(cards()).toEqual(expected)
	})

	it("shows every card to a superuser", () => {
		renderAs(user([], true))
		expect(cards()).toEqual(["Club Administration", "Event Administration", "Document Library"])
	})
})
