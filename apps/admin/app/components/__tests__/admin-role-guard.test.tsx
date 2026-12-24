import { render, screen } from "@testing-library/react"
import { usePathname, useRouter } from "next/navigation"

import { useAuth } from "../../../lib/auth-context"
import { AdminRoleGuard } from "../admin-role-guard"

jest.mock("next/navigation", () => ({ usePathname: jest.fn(), useRouter: jest.fn() }))
jest.mock("../../../lib/auth-context", () => ({ useAuth: jest.fn() }))

const replace = jest.fn()

function renderAt(
	pathname: string,
	access: {
		hasAdminAccess?: boolean
		hasBoardAccess?: boolean
		hasPayoutsAccess?: boolean
		hasCheckInAccess?: boolean
		isAuthenticated?: boolean
	},
) {
	jest.mocked(usePathname).mockReturnValue(pathname)
	jest.mocked(useRouter).mockReturnValue({ replace } as unknown as ReturnType<typeof useRouter>)
	jest.mocked(useAuth).mockReturnValue({
		isLoading: false,
		isAuthenticated: true,
		hasAdminAccess: false,
		hasBoardAccess: false,
		hasPayoutsAccess: false,
		hasCheckInAccess: false,
		...access,
	} as ReturnType<typeof useAuth>)
	render(
		<AdminRoleGuard>
			<p>content</p>
		</AdminRoleGuard>,
	)
}

describe("AdminRoleGuard", () => {
	beforeEach(() => replace.mockClear())

	it.each(["/", "/club", "/events/123"])(
		"sends a Board-only user from %s to the library",
		(path) => {
			renderAt(path, { hasBoardAccess: true })

			expect(replace).toHaveBeenCalledWith("/library")
			expect(screen.queryByText("content")).not.toBeInTheDocument()
		},
	)

	it.each(["/library", "/library/files/4", "/library/search"])(
		"lets a Board-only user use %s",
		(path) => {
			renderAt(path, { hasBoardAccess: true })

			expect(replace).not.toHaveBeenCalled()
			expect(screen.getByText("content")).toBeInTheDocument()
		},
	)

	it("keeps a Payouts-only user to the payouts pages", () => {
		renderAt("/events/7", { hasPayoutsAccess: true })
		expect(replace).toHaveBeenCalledWith("/payouts")

		replace.mockClear()
		renderAt("/payouts/7", { hasPayoutsAccess: true })
		expect(replace).not.toHaveBeenCalled()
	})

	it("keeps a Starter to check-in", () => {
		renderAt("/payouts", { hasCheckInAccess: true })
		expect(replace).toHaveBeenCalledWith("/check-in")

		replace.mockClear()
		renderAt("/check-in/7", { hasCheckInAccess: true })
		expect(replace).not.toHaveBeenCalled()
	})

	it("combines narrow roles: both areas and the dashboard, nothing else", () => {
		const both = { hasBoardAccess: true, hasPayoutsAccess: true }
		for (const path of ["/", "/library", "/payouts"]) renderAt(path, both)
		expect(replace).not.toHaveBeenCalled()

		renderAt("/events", both)
		expect(replace).toHaveBeenCalledWith("/")
	})

	it("lets a Payouts-only user choose their email alerts, but not a role with none", () => {
		renderAt("/email-alerts", { hasPayoutsAccess: true })
		expect(replace).not.toHaveBeenCalled()

		renderAt("/email-alerts", { hasCheckInAccess: true })
		expect(replace).toHaveBeenCalledWith("/check-in")
	})

	it("sends a user with no role to /restricted", () => {
		renderAt("/library", {})

		expect(replace).toHaveBeenCalledWith("/restricted")
	})

	it("lets an admin go anywhere", () => {
		renderAt("/events", { hasAdminAccess: true })

		expect(replace).not.toHaveBeenCalled()
		expect(screen.getByText("content")).toBeInTheDocument()
	})

	it("leaves signed-out visitors on the sign-in page", () => {
		renderAt("/sign-in", { isAuthenticated: false })

		expect(replace).not.toHaveBeenCalled()
	})
})
