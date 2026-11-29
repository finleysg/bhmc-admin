import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import { hardNavigate } from "../../../lib/landing-page"
import SignInPage from "../page"

const loginMock = jest.fn()
let returnUrl: string | null = null

jest.mock("../../../lib/auth-context", () => ({
	useAuth: () => ({ login: loginMock }),
}))
jest.mock("next/navigation", () => ({
	useSearchParams: () => ({ get: () => returnUrl }),
}))
jest.mock("../../../lib/landing-page", () => ({
	...jest.requireActual<object>("../../../lib/landing-page"),
	hardNavigate: jest.fn(),
}))

const clubAdmin = { isSuperuser: false, groups: ["Club Admin"] }

async function signIn() {
	const user = userEvent.setup()
	render(<SignInPage />)
	await user.type(screen.getByPlaceholderText("Enter your email"), "a@example.com")
	await user.type(screen.getByPlaceholderText("Enter your password"), "secret")
	await user.click(screen.getByRole("button", { name: "Sign In" }))
}

describe("SignInPage", () => {
	beforeEach(() => {
		loginMock.mockReset()
		jest.mocked(hardNavigate).mockReset()
		returnUrl = null
	})

	it("loads the user's landing page after signing in", async () => {
		loginMock.mockResolvedValue({ success: true, user: clubAdmin })

		await signIn()

		await waitFor(() => expect(hardNavigate).toHaveBeenCalledWith("/club"))
		expect(loginMock).toHaveBeenCalledWith("a@example.com", "secret")
	})

	it("loads the superuser's dashboard", async () => {
		loginMock.mockResolvedValue({ success: true, user: { isSuperuser: true, groups: [] } })

		await signIn()

		await waitFor(() => expect(hardNavigate).toHaveBeenCalledWith("/"))
	})

	it("returns to the deep link the user was sent away from", async () => {
		returnUrl = "/events/12"
		loginMock.mockResolvedValue({ success: true, user: clubAdmin })

		await signIn()

		await waitFor(() => expect(hardNavigate).toHaveBeenCalledWith("/events/12"))
	})

	it("stays on the form and shows the error when sign-in fails", async () => {
		loginMock.mockResolvedValue({ success: false, error: "Unable to log in" })

		await signIn()

		expect(await screen.findByText("Unable to log in")).toBeInTheDocument()
		expect(hardNavigate).not.toHaveBeenCalled()
		expect(screen.getByRole("button", { name: "Sign In" })).toBeEnabled()
	})
})
