import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import { restoreVersion } from "../../actions"
import { VersionList } from "../version-list"

jest.mock("../../actions", () => ({ restoreVersion: jest.fn() }))
jest.mock("sonner", () => ({ toast: { success: jest.fn() } }))

const version = (n: number, restoredFromVersion: number | null = null) => ({
	version: n,
	originalFilename: "budget.xlsx",
	contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	size: 2048,
	uploadedAt: "2026-11-02 15:00:00",
	uploadedBy: `Uploader ${n}`,
	restoredFromVersion,
})

const versions = [version(3, 1), version(2), version(1)]

describe("VersionList", () => {
	it("lists every version newest first, each with a download link", () => {
		render(
			<VersionList fileId={7} currentVersion={3} versions={versions} isDocumentAdmin={false} />,
		)

		const items = screen.getAllByRole("listitem")
		expect(items.map((li) => li.querySelector("span")?.textContent)).toEqual(["v3", "v2", "v1"])
		expect(screen.getByText(/Uploader 3.*restored from v1.*current/)).toBeInTheDocument()
		expect(screen.getAllByRole("link", { name: "Download" })[1]).toHaveAttribute(
			"href",
			"/api/library/files/7/versions/2?disposition=attachment",
		)
		expect(screen.queryByRole("button", { name: /restore/i })).not.toBeInTheDocument()
	})

	it("lets a document admin restore any earlier version", async () => {
		const user = userEvent.setup()
		jest.mocked(restoreVersion).mockResolvedValue({ status: "success", message: "Restored" })
		render(<VersionList fileId={7} currentVersion={3} versions={versions} isDocumentAdmin />)

		const buttons = screen.getAllByRole("button", { name: "Restore this version" })
		expect(buttons).toHaveLength(2)
		await user.click(buttons[1])

		await waitFor(() => expect(restoreVersion).toHaveBeenCalledWith(7, 1))
	})
})
