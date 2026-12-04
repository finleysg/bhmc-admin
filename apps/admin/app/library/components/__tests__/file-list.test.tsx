import { render, screen, within } from "@testing-library/react"

import type { LibraryFileItem } from "@repo/domain/types"

import { FileList } from "../file-list"

const file = (
	id: number,
	name: string,
	published: LibraryFileItem["published"],
): LibraryFileItem => ({
	id,
	name,
	folderId: 3,
	contentType: "application/pdf",
	size: 1024,
	version: 1,
	versionCount: 1,
	tags: [],
	updatedAt: "2026-12-03 23:38:08",
	updatedBy: "Pat",
	published,
})

describe("FileList", () => {
	it("marks published files as public, with their public title", () => {
		render(
			<FileList
				files={[
					{
						file: file(4, "2026-12-10 Teesheet.pdf", {
							title: "Teesheet",
							documentType: "T",
							eventId: 721,
						}),
					},
					{ file: file(9, "Minutes.pdf", null) },
				]}
			/>,
		)

		const [published, privateFile] = screen.getAllByRole("listitem")
		expect(within(published).getByText("Public")).toHaveAttribute(
			"title",
			'On the public site as "Teesheet"',
		)
		expect(within(privateFile).queryByText("Public")).not.toBeInTheDocument()
	})
})
