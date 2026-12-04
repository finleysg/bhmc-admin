import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import { DocumentsUpload } from "../documents-upload"

const refresh = jest.fn()
jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }))
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }))

describe("DocumentsUpload", () => {
	it("posts all the chosen files at once and shows how each was filed", async () => {
		const fetchMock = jest.fn().mockResolvedValue({
			ok: true,
			json: () =>
				Promise.resolve([
					{
						filename: "2026-12-10 Teesheet.pdf",
						document: { id: 4, title: "Teesheet", documentType: "T", updatedAt: "" },
					},
					{ filename: "notes.exe", error: "That file type isn't allowed" },
				]),
		})
		global.fetch = fetchMock
		render(<DocumentsUpload eventId={7} />)

		await userEvent.upload(screen.getByTestId("documents-input"), [
			new File(["%PDF"], "2026-12-10 Teesheet.pdf", { type: "application/pdf" }),
			new File(["%PDF"], "2026-12-10 East Flights.pdf", { type: "application/pdf" }),
		])

		const [url, init] = fetchMock.mock.calls[0] as [string, { body: FormData }]
		expect(url).toBe("/api/events/7/documents/files")
		expect(init.body.getAll("files")).toHaveLength(2)
		expect(
			await screen.findByText('2026-12-10 Teesheet.pdf: posted as Tee Times "Teesheet"'),
		).toBeInTheDocument()
		expect(screen.getByText("notes.exe: That file type isn't allowed")).toBeInTheDocument()
		expect(refresh).toHaveBeenCalled()
	})
})
