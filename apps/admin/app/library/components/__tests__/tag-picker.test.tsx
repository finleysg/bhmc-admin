import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import { setFileTags } from "../../actions"
import { TagPicker } from "../tag-picker"

jest.mock("../../actions", () => ({ setFileTags: jest.fn() }))
jest.mock("sonner", () => ({ toast: { success: jest.fn() } }))

// cmdk scrolls the highlighted item into view; jsdom has no layout.
Element.prototype.scrollIntoView = jest.fn()

const setFileTagsMock = jest.mocked(setFileTags)

const allTags = [
	{ id: 1, name: "minutes" },
	{ id: 2, name: "budget" },
]

const sentNames = () => setFileTagsMock.mock.calls[0][2].getAll("names")

describe("TagPicker", () => {
	beforeEach(() => {
		setFileTagsMock.mockReset()
		setFileTagsMock.mockResolvedValue({ status: "success", message: "Tags saved" })
	})

	it("removes a tag", async () => {
		const user = userEvent.setup()
		render(<TagPicker fileId={5} tags={allTags} allTags={allTags} />)

		await user.click(screen.getByRole("button", { name: "Remove tag minutes" }))

		await waitFor(() => expect(setFileTagsMock).toHaveBeenCalled())
		expect(setFileTagsMock.mock.calls[0][0]).toBe(5)
		expect(sentNames()).toEqual(["budget"])
	})

	it("adds an existing tag the file doesn't have", async () => {
		const user = userEvent.setup()
		render(<TagPicker fileId={5} tags={[allTags[0]]} allTags={allTags} />)

		await user.click(screen.getByRole("button", { name: /add tag/i }))
		expect(screen.queryByRole("option", { name: "minutes" })).not.toBeInTheDocument()
		await user.click(screen.getByRole("option", { name: "budget" }))

		await waitFor(() => expect(sentNames()).toEqual(["minutes", "budget"]))
	})

	it("offers to create a tag that doesn't exist, but not one that does in another case", async () => {
		const user = userEvent.setup()
		render(<TagPicker fileId={5} tags={[]} allTags={allTags} />)

		await user.click(screen.getByRole("button", { name: /add tag/i }))
		await user.type(screen.getByPlaceholderText("Find or create a tag"), "Budget")
		expect(screen.queryByRole("option", { name: /create/i })).not.toBeInTheDocument()

		await user.clear(screen.getByPlaceholderText("Find or create a tag"))
		await user.type(screen.getByPlaceholderText("Find or create a tag"), "  Contracts  2026 ")
		await user.click(screen.getByRole("option", { name: "Create ‘Contracts 2026’" }))

		await waitFor(() => expect(sentNames()).toEqual(["Contracts 2026"]))
	})
})
