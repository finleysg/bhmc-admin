/**
 * @jest-environment jsdom
 */
import { render, screen } from "@testing-library/react"
import React from "react"

import { SidebarNav } from "../../app/components/sidebar"

const mockUseAuth = jest.fn()
jest.mock("../auth-context", () => ({
	// eslint-disable-next-line @typescript-eslint/no-unsafe-return
	useAuth: () => mockUseAuth(),
}))

jest.mock("next/navigation", () => ({
	usePathname: () => "/",
}))

function signedInAs(groups: string[], isSuperuser = false) {
	mockUseAuth.mockReturnValue({
		user: { isSuperuser, groups },
		isAuthenticated: true,
		isAdmin: isSuperuser,
		isStaff: false,
	})
}

describe("SidebarNav Administration link", () => {
	it.each([["Event Admin"], ["Club Admin"], ["Board"]])("shows for %s", (group) => {
		signedInAs([group])
		render(<SidebarNav />)
		expect(screen.getByRole("link", { name: /administration/i })).toBeTruthy()
	})

	it("shows for a superuser", () => {
		signedInAs([], true)
		render(<SidebarNav />)
		expect(screen.getByRole("link", { name: /administration/i })).toBeTruthy()
	})

	it("is hidden for a member with no admin role", () => {
		signedInAs(["Document Admin"])
		render(<SidebarNav />)
		expect(screen.queryByRole("link", { name: /administration/i })).toBeNull()
	})

	it("is hidden when signed out", () => {
		mockUseAuth.mockReturnValue({
			user: null,
			isAuthenticated: false,
			isAdmin: false,
			isStaff: false,
		})
		render(<SidebarNav />)
		expect(screen.queryByRole("link", { name: /administration/i })).toBeNull()
	})
})
