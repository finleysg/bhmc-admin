import { render, screen } from "@testing-library/react"
import { usePathname } from "next/navigation"

import { useAuth } from "../../../lib/auth-context"
import Header from "../header"

jest.mock("next/navigation", () => ({ usePathname: jest.fn() }))
jest.mock("../../../lib/auth-context", () => ({ useAuth: jest.fn() }))

const signedInAs = (user: { firstName: string; lastName: string; email: string } | null) => {
	jest.mocked(usePathname).mockReturnValue("/")
	jest.mocked(useAuth).mockReturnValue({ user } as ReturnType<typeof useAuth>)
	render(<Header />)
}

describe("Header", () => {
	it("shows the signed-in user's name", () => {
		signedInAs({ firstName: "Pat", lastName: "Golfer", email: "pat@example.com" })

		expect(screen.getByText("Pat Golfer")).toBeInTheDocument()
	})

	it("falls back to the email when the account has no name", () => {
		signedInAs({ firstName: "", lastName: "", email: "pat@example.com" })

		expect(screen.getByText("pat@example.com")).toBeInTheDocument()
	})

	it("shows only the title and theme toggle when signed out", () => {
		signedInAs(null)

		expect(screen.getByRole("banner")).toHaveTextContent(/^BHMC Administration$/)
	})
})
