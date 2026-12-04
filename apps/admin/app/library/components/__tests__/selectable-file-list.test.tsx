import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import type { LibraryFileItem } from "@repo/domain/types"

import { deleteFiles, tagFiles } from "../../actions"
import { SelectableFileList } from "../selectable-file-list"

jest.mock("../../actions", () => ({
	deleteFiles: jest.fn(),
	moveFiles: jest.fn(),
	tagFiles: jest.fn(),
}))
jest.mock("sonner", () => ({ toast: { success: jest.fn() } }))

const file = (id: number, name: string, tags: string[] = []): LibraryFileItem => ({
	id,
	name,
	folderId: 3,
	contentType: "application/pdf",
	size: 1024,
	version: 1,
	versionCount: 1,
	tags: tags.map((t, i) => ({ id: id * 10 + i, name: t })),
	updatedAt: "2026-11-02 15:00:00",
	updatedBy: "Pat",
	published: null,
})

const files = [
	file(1, "April.pdf", ["2024"]),
	file(2, "May.pdf"),
	file(3, "June.pdf", ["draft"]),
	file(4, "July.pdf"),
].map((f) => ({ file: f }))

const renderList = (isDocumentAdmin = true) =>
	render(
		<SelectableFileList files={files} tree={[]} isDocumentAdmin={isDocumentAdmin} allTags={[]} />,
	)

const box = (name: string) => screen.getByRole("checkbox", { name: `Select ${name}` })

describe("SelectableFileList", () => {
	beforeEach(() => jest.clearAllMocks())

	it("shows the bulk actions once a file is selected", async () => {
		const user = userEvent.setup()
		renderList()

		expect(screen.queryByRole("button", { name: /Move/ })).not.toBeInTheDocument()
		await user.click(box("May.pdf"))

		expect(screen.getByText("1 file selected")).toBeInTheDocument()
		expect(box("May.pdf")).toBeChecked()
		for (const name of ["Tag", "Move", "Delete", "Clear"]) {
			expect(screen.getByRole("button", { name })).toBeInTheDocument()
		}
		await user.click(screen.getByRole("button", { name: "Clear" }))
		expect(box("May.pdf")).not.toBeChecked()
	})

	it("selects a range with shift-click, and everything with the header checkbox", async () => {
		const user = userEvent.setup()
		renderList()

		await user.click(box("April.pdf"))
		await user.keyboard("{Shift>}")
		await user.click(box("June.pdf"))
		await user.keyboard("{/Shift}")
		expect(screen.getByText("3 files selected")).toBeInTheDocument()
		expect(box("July.pdf")).not.toBeChecked()

		await user.click(screen.getByRole("checkbox", { name: "Select all files" }))
		expect(screen.getByText("4 files selected")).toBeInTheDocument()
		await user.click(screen.getByRole("checkbox", { name: "Clear selection" }))
		expect(screen.getByText("Select files")).toBeInTheDocument()
	})

	it("offers only Tag to a board member who is not a document admin", async () => {
		const user = userEvent.setup()
		renderList(false)

		await user.click(box("April.pdf"))

		expect(screen.getByRole("button", { name: "Tag" })).toBeInTheDocument()
		expect(screen.queryByRole("button", { name: "Move" })).not.toBeInTheDocument()
		expect(screen.queryByRole("button", { name: "Delete" })).not.toBeInTheDocument()
	})

	it("sends the selected files to Trash after confirming", async () => {
		const user = userEvent.setup()
		jest.mocked(deleteFiles).mockResolvedValue({ status: "success", message: "2 files moved" })
		renderList()

		await user.click(box("April.pdf"))
		await user.click(box("July.pdf"))
		await user.click(screen.getByRole("button", { name: "Delete" }))
		const dialog = screen.getByRole("dialog", { name: "Delete 2 files?" })
		await user.click(within(dialog).getByRole("button", { name: "Move to Trash" }))

		await waitFor(() => expect(deleteFiles).toHaveBeenCalledWith([1, 4]))
	})

	it("adds and removes tags across the selection, offering the selected files' tags to remove", async () => {
		const user = userEvent.setup()
		jest.mocked(tagFiles).mockResolvedValue({ status: "success", message: "Tags updated" })
		renderList()

		await user.click(box("April.pdf"))
		await user.click(box("June.pdf"))
		await user.click(screen.getByRole("button", { name: "Tag" }))
		const dialog = screen.getByRole("dialog", { name: "Tag 2 files" })
		await user.type(within(dialog).getByPlaceholderText("Find or create a tag"), "minutes")
		await user.click(within(dialog).getByRole("option", { name: "Create ‘minutes’" }))
		await user.click(within(dialog).getByRole("checkbox", { name: "draft" }))
		expect(within(dialog).getByRole("checkbox", { name: "2024" })).not.toBeChecked()
		await user.click(within(dialog).getByRole("button", { name: "Save tags" }))

		await waitFor(() => expect(tagFiles).toHaveBeenCalled())
		const [ids, , formData] = jest.mocked(tagFiles).mock.calls[0]
		expect(ids).toEqual([1, 3])
		expect(formData.getAll("add")).toEqual(["minutes"])
		expect(formData.getAll("remove")).toEqual(["draft"])
		await waitFor(() => expect(screen.getByText("Select files")).toBeInTheDocument())
	})
})
