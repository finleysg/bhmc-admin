import { render, screen } from "@testing-library/react"
import { PlayerLink } from "../../components/player-link"

let mockIsAuthenticated = false
jest.mock("../auth-context", () => ({
	useAuth: () => ({ isAuthenticated: mockIsAuthenticated }),
}))

const player = { id: 42, first_name: "Test", last_name: "Player" }

test("links signed-in members to the player's directory page", () => {
	mockIsAuthenticated = true
	render(<PlayerLink player={player} />)
	expect(screen.getByRole("link", { name: "Test Player" }).getAttribute("href")).toBe(
		"/member/directory/42",
	)
})

test("shows a plain name to signed-out visitors", () => {
	mockIsAuthenticated = false
	render(<PlayerLink player={player} />)
	expect(screen.getByText("Test Player")).toBeTruthy()
	expect(screen.queryByRole("link")).toBeNull()
})
