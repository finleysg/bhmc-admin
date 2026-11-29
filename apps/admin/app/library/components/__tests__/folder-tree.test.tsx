import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import { FolderTree } from "../folder-tree"

const folder = (id: number, name: string, parentId: number | null) => ({
	id,
	name,
	parentId,
	restricted: false,
})

const folders = [
	folder(1, "Tournament Files", null),
	folder(2, "2024", 1),
	folder(3, "Points", 2),
	folder(4, "Finances", null),
	folder(5, "Reports", 4),
]

describe("FolderTree", () => {
	it("starts with every folder collapsed", () => {
		render(<FolderTree folders={folders} />)

		expect(screen.getByRole("link", { name: "Tournament Files" })).toBeInTheDocument()
		expect(screen.getByRole("link", { name: "Finances" })).toBeInTheDocument()
		expect(screen.queryByRole("link", { name: "2024" })).not.toBeInTheDocument()
		expect(screen.queryByRole("link", { name: "Reports" })).not.toBeInTheDocument()
	})

	it("expands the path to the open folder", () => {
		render(<FolderTree folders={folders} currentId={3} />)

		expect(screen.getByRole("link", { name: "2024" })).toBeInTheDocument()
		expect(screen.getByRole("link", { name: "Points" })).toHaveAttribute("aria-current", "page")
		expect(screen.queryByRole("link", { name: "Reports" })).not.toBeInTheDocument()
	})

	it("toggles a folder open and closed", async () => {
		const user = userEvent.setup()
		render(<FolderTree folders={folders} />)

		const toggle = screen.getByRole("button", { name: "Expand Finances" })
		expect(toggle).toHaveAttribute("aria-expanded", "false")
		await user.click(toggle)
		expect(screen.getByRole("link", { name: "Reports" })).toBeInTheDocument()

		await user.click(screen.getByRole("button", { name: "Collapse Finances" }))
		expect(screen.queryByRole("link", { name: "Reports" })).not.toBeInTheDocument()
	})

	it("has no toggle on a folder without subfolders", () => {
		render(<FolderTree folders={folders} currentId={5} />)

		expect(screen.queryByRole("button", { name: /Reports/ })).not.toBeInTheDocument()
	})
})
