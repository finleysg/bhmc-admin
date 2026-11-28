import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import type { FormState } from "@/lib/form-state"

import { AccessDialog } from "../access-dialog"

jest.mock("sonner", () => ({ toast: { success: jest.fn() } }))

const members = [
	{ userId: 1, name: "Ada Admin", email: "ada@example.com", isDocumentAdmin: true },
	{ userId: 2, name: "Bo Board", email: "bo@example.com", isDocumentAdmin: false },
	{ userId: 3, name: "Cy Board", email: "cy@example.com", isDocumentAdmin: false },
]

describe("AccessDialog", () => {
	const action = jest.fn<Promise<FormState>, [FormState, FormData]>()
	const onOpenChange = jest.fn()

	beforeEach(() => {
		action.mockReset()
		action.mockResolvedValue({ status: "success", message: "Access restricted" })
		onOpenChange.mockReset()
	})

	const renderDialog = (restricted: boolean, memberIds: number[]) =>
		render(
			<AccessDialog
				open
				onOpenChange={onOpenChange}
				folderName="Executive"
				restricted={restricted}
				memberIds={memberIds}
				members={members}
				action={action}
			/>,
		)

	it("always includes document admins, labeled as such", () => {
		renderDialog(true, [2])

		const admin = screen.getByRole("checkbox", { name: "Ada Admin" })
		expect(admin).toBeChecked()
		expect(admin).toBeDisabled()
		expect(screen.getByText(/document admin, always has access/i)).toBeInTheDocument()
		expect(screen.getByRole("checkbox", { name: "Bo Board" })).toBeChecked()
		expect(screen.getByRole("checkbox", { name: "Cy Board" })).not.toBeChecked()
	})

	it("hides the member list until the folder is restricted", async () => {
		const user = userEvent.setup()
		renderDialog(false, [])

		expect(screen.queryByRole("checkbox", { name: "Bo Board" })).not.toBeInTheDocument()
		await user.click(screen.getByRole("checkbox", { name: "Only chosen board members" }))
		expect(screen.getByRole("checkbox", { name: "Bo Board" })).toBeInTheDocument()
	})

	it("submits the restriction and chosen members, then closes", async () => {
		const user = userEvent.setup()
		renderDialog(true, [2])

		await user.click(screen.getByRole("checkbox", { name: "Cy Board" }))
		await user.click(screen.getByRole("button", { name: "Save" }))

		await waitFor(() => expect(action).toHaveBeenCalled())
		const formData = action.mock.calls[0][1]
		expect(formData.get("restricted")).toBe("on")
		expect(formData.getAll("userIds")).toEqual(["2", "3"])
		await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
	})
})
