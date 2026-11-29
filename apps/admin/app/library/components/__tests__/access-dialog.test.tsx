import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import type { AdminRole } from "@repo/domain/types"

import type { FormState } from "@/lib/form-state"

import { AccessDialog } from "../access-dialog"

jest.mock("sonner", () => ({ toast: { success: jest.fn() } }))

describe("AccessDialog", () => {
	const action = jest.fn<Promise<FormState>, [FormState, FormData]>()
	const onOpenChange = jest.fn()

	beforeEach(() => {
		action.mockReset()
		action.mockResolvedValue({ status: "success", message: "Access restricted" })
		onOpenChange.mockReset()
	})

	const renderDialog = (restricted: boolean, roles: AdminRole[]) =>
		render(
			<AccessDialog
				open
				onOpenChange={onOpenChange}
				folderName="Executive"
				restricted={restricted}
				roles={roles}
				action={action}
			/>,
		)

	it("always includes document admins, with a read-only tick, and checks the folder's roles", async () => {
		const user = userEvent.setup()
		renderDialog(true, ["club-admin"])

		const admin = screen.getByRole("checkbox", { name: "Document Admin" })
		expect(admin).toBeChecked()
		expect(admin).not.toBeDisabled()
		expect(admin).toHaveAttribute("aria-readonly", "true")
		await user.click(admin)
		expect(admin).toBeChecked()
		expect(screen.getByText(/always has access/i)).toBeInTheDocument()
		expect(screen.getByRole("checkbox", { name: "Club Admin" })).toBeChecked()
		expect(screen.getByRole("checkbox", { name: "Event Admin" })).not.toBeChecked()
		expect(screen.queryByRole("checkbox", { name: "Board" })).not.toBeInTheDocument()
	})

	it("hides the role list until the folder is restricted", async () => {
		const user = userEvent.setup()
		renderDialog(false, [])

		expect(screen.queryByRole("checkbox", { name: "Club Admin" })).not.toBeInTheDocument()
		await user.click(screen.getByRole("checkbox", { name: "Only board members with chosen roles" }))
		expect(screen.getByRole("checkbox", { name: "Club Admin" })).toBeInTheDocument()
	})

	it("submits the restriction and chosen roles, then closes", async () => {
		const user = userEvent.setup()
		renderDialog(true, ["club-admin"])

		await user.click(screen.getByRole("checkbox", { name: "Event Admin" }))
		await user.click(screen.getByRole("button", { name: "Save" }))

		await waitFor(() => expect(action).toHaveBeenCalled())
		const formData = action.mock.calls[0][1]
		expect(formData.get("restricted")).toBe("on")
		expect(formData.getAll("roles")).toEqual(["club-admin", "event-admin"])
		await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
	})
})
