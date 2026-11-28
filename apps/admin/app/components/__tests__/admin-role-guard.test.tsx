import { render, screen } from "@testing-library/react"
import { usePathname, useRouter } from "next/navigation"

import { useAuth } from "../../../lib/auth-context"
import { AdminRoleGuard } from "../admin-role-guard"

jest.mock("next/navigation", () => ({ usePathname: jest.fn(), useRouter: jest.fn() }))
jest.mock("../../../lib/auth-context", () => ({ useAuth: jest.fn() }))

const replace = jest.fn()

function renderAt(
	pathname: string,
	access: { hasAdminAccess?: boolean; hasBoardAccess?: boolean; isAuthenticated?: boolean },
) {
	jest.mocked(usePathname).mockReturnValue(pathname)
	jest.mocked(useRouter).mockReturnValue({ replace } as unknown as ReturnType<typeof useRouter>)
	jest.mocked(useAuth).mockReturnValue({
		isLoading: false,
		isAuthenticated: true,
		hasAdminAccess: false,
		hasBoardAccess: false,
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
