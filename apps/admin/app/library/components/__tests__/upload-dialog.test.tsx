import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useRouter } from "next/navigation"

import { UploadDialog } from "../upload-dialog"

jest.mock("next/navigation", () => ({ useRouter: jest.fn() }))
// The folder picker is a Radix select; these tests are about the upload itself.
jest.mock("../folder-select", () => ({ FolderSelect: () => null }))

const refresh = jest.fn()

const respond = (status: number, body: unknown) =>
	Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response)

const pdf = (name = "minutes.pdf") => new File(["%PDF-1.7"], name, { type: "application/pdf" })

function renderDialog() {
	render(
		<UploadDialog
			open
			onOpenChange={() => {}}
			target={{ type: "folder", folderId: 4, folders: [] }}
		/>,
	)
	return screen.getByLabelText("Choose files")
}

describe("UploadDialog", () => {
	let fetchMock: jest.Mock

	beforeEach(() => {
		fetchMock = jest.fn()
		global.fetch = fetchMock
		refresh.mockClear()
		jest.mocked(useRouter).mockReturnValue({ refresh } as unknown as ReturnType<typeof useRouter>)
	})

	it("rejects disallowed types and files over 50 MB before sending", async () => {
		const user = userEvent.setup({ applyAccept: false })
		const big = pdf("huge.pdf")
		Object.defineProperty(big, "size", { value: 51 * 1024 * 1024 })

		await user.upload(renderDialog(), [new File(["<svg/>"], "logo.svg"), big])

		expect(await screen.findByText("This type of file isn't allowed")).toBeInTheDocument()
		expect(screen.getByText("Larger than 50 MB")).toBeInTheDocument()
		expect(screen.getByRole("button", { name: "Upload" })).toBeDisabled()
		expect(fetchMock).not.toHaveBeenCalled()
	})

	it("asks what to do when the name is taken, then resends with the choice", async () => {
		const user = userEvent.setup()
		fetchMock
			.mockReturnValueOnce(
				respond(409, {
					message: "A file named minutes.pdf is already in this folder",
					conflict: { fileId: 9, name: "minutes.pdf" },
				}),
			)
			.mockReturnValueOnce(respond(200, { id: 9 }))

		await user.upload(renderDialog(), pdf())
		await user.click(await screen.findByRole("button", { name: "Upload" }))
		await user.click(await screen.findByRole("button", { name: "Add as new version" }))

		await waitFor(() => expect(screen.getByLabelText("Done")).toBeInTheDocument())
		const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit]
		expect(url).toBe("/api/library/folders/4/files")
		expect((init.body as FormData).get("onConflict")).toBe("version")
		expect((fetchMock.mock.calls[0] as [string, RequestInit])[1].body).toBeInstanceOf(FormData)
		expect(
			((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as FormData).get("onConflict"),
		).toBeNull()
		expect(refresh).toHaveBeenCalled()
	})

	it("shows the API's reason when an upload fails", async () => {
		const user = userEvent.setup()
		fetchMock.mockReturnValueOnce(
			respond(400, { message: "The file's contents don't match its type" }),
		)

		await user.upload(renderDialog(), pdf())
		await user.click(await screen.findByRole("button", { name: "Upload" }))

		expect(await screen.findByText("The file's contents don't match its type")).toBeInTheDocument()
		expect(refresh).not.toHaveBeenCalled()
	})
})
