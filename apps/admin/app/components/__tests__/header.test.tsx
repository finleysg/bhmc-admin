import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { usePathname } from "next/navigation"

import { useAuth } from "../../../lib/auth-context"
import { hardNavigate } from "../../../lib/landing-page"
import Header from "../header"

jest.mock("next/navigation", () => ({ usePathname: jest.fn() }))
jest.mock("../../../lib/auth-context", () => ({ useAuth: jest.fn() }))
jest.mock("../../../lib/landing-page", () => ({ hardNavigate: jest.fn() }))

const logout = jest.fn()
const pat = {
	firstName: "Pat",
	lastName: "Golfer",
	email: "pat@example.com",
	isSuperuser: false,
	groups: [] as string[],
}

const signedInAs = (user: typeof pat | null) => {
	jest.mocked(usePathname).mockReturnValue("/")
	jest.mocked(useAuth).mockReturnValue({ user, logout } as unknown as ReturnType<typeof useAuth>)
	render(<Header />)
}

const chooseSignOut = async () => {
	const user = userEvent.setup()
	await user.click(screen.getByRole("button", { name: "Pat Golfer" }))
	await user.click(await screen.findByRole("menuitem", { name: "Sign out" }))
	return user
}

const signOut = async () => {
	const user = await chooseSignOut()
	await user.click(await screen.findByRole("button", { name: "Sign out" }))
}

describe("Header", () => {
	beforeEach(() => jest.clearAllMocks())

	it("shows the signed-in user's name", () => {
		signedInAs(pat)

		expect(screen.getByText("Pat Golfer")).toBeInTheDocument()
	})

	it("falls back to the email when the account has no name", () => {
		signedInAs({ ...pat, firstName: "", lastName: "" })

		expect(screen.getByText("pat@example.com")).toBeInTheDocument()
	})

	it("shows only the title and theme toggle when signed out", () => {
		signedInAs(null)

		expect(screen.getByRole("banner")).toHaveTextContent(/^BHMC Administration$/)
	})

	it("asks first, saying that bhmc.org is signed out too", async () => {
		signedInAs(pat)

		const user = await chooseSignOut()

		expect(await screen.findByRole("dialog", { name: "Sign out?" })).toHaveTextContent("bhmc.org")

		await user.keyboard("{Escape}")

		await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
		expect(logout).not.toHaveBeenCalled()
	})

	it("signs out once confirmed and loads the sign-in page", async () => {
		logout.mockResolvedValue(true)
		signedInAs(pat)

		await signOut()

		await waitFor(() => expect(hardNavigate).toHaveBeenCalledWith("/sign-in"))
	})

	it("stays put and says so when signing out fails", async () => {
		logout.mockResolvedValue(false)
		signedInAs(pat)

		await signOut()

		expect(await screen.findByText(/Could not sign out/)).toBeInTheDocument()
		expect(hardNavigate).not.toHaveBeenCalled()
	})
})
