import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import type { LibraryFolderNode } from "@repo/domain/types"

import { MoveDialog } from "../move-dialog"

// The real folder picker is a Radix select; a plain select is enough to choose a destination.
jest.mock("../folder-select", () => ({
	FolderSelect: ({
		id,
		options,
		value,
		onChange,
	}: {
		id: string
		options: (number | null)[]
		value: number | null
		onChange: (value: number | null) => void
	}) => (
		<select
			id={id}
			value={value ?? "root"}
			onChange={(e) => onChange(e.target.value === "root" ? null : Number(e.target.value))}
		>
			{options.map((o) => (
				<option key={o ?? "root"} value={o ?? "root"}>
					{o ?? "root"}
				</option>
			))}
		</select>
	),
}))

const folders: LibraryFolderNode[] = [
	{ id: 1, name: "Events", parentId: null, restricted: false },
	{ id: 2, name: "Executive", parentId: null, restricted: true },
]

const renderDialog = (published: string[]) =>
	render(
		<MoveDialog
			open
			onOpenChange={jest.fn()}
			item={{ type: "file", folderId: 1 }}
			name="2026-12-10 Teesheet.pdf"
			folders={folders}
			action={jest.fn()}
			published={published}
		/>,
	)

describe("MoveDialog", () => {
	it("warns that a published file stays public when moved into a restricted folder", async () => {
		renderDialog(["2026-12-10 Teesheet.pdf"])
		expect(screen.queryByText(/stays public/)).not.toBeInTheDocument()

		await userEvent.selectOptions(screen.getByLabelText("Move to"), "2")

		expect(
			screen.getByText(
				"2026-12-10 Teesheet.pdf is published on the public site and stays public after the move, even in a restricted folder.",
			),
		).toBeInTheDocument()
	})

	it("says nothing about the public site for files that aren't published", async () => {
		renderDialog([])

		await userEvent.selectOptions(screen.getByLabelText("Move to"), "2")

		expect(screen.queryByText(/public site/)).not.toBeInTheDocument()
	})
})
