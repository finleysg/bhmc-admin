import { Editor } from "@tiptap/react"

import { contentExtensions } from "../extensions"

/** Load markdown into a real editor and read it back, as opening and saving a page does. */
function roundTrip(markdown: string): string {
	const editor = new Editor({ extensions: contentExtensions, content: markdown })
	const result = (editor.storage as any).markdown.getMarkdown() as string
	editor.destroy()
	return result
}

/** Each table row's cells, trimmed, ignoring the separator row. */
function tableCells(markdown: string): string[][] {
	return markdown
		.split(/\r?\n/)
		.filter((line) => line.includes("|") && !/^[\s|:-]+$/.test(line))
		.map((line) =>
			line
				.replace(/^\s*\|/, "")
				.replace(/\|\s*$/, "")
				.split("|")
				.map((cell) => cell.trim()),
		)
}

describe("content editor schema", () => {
	// The east-west course page as stored: header row, separator, and two body rows.
	const coursePage = [
		"Gold White Rating: __67.9__\\",
		"Total Yards: __5805__",
		"",
		"Hole | 1 | 2 | 3",
		"------ | ------ | ------ | ------",
		"Tee   | G | W | W",
		"Hcp | 8 | 12 | 18",
	].join("\r\n")

	it("keeps a GFM table as a table", () => {
		const saved = roundTrip(coursePage)

		expect(tableCells(saved)).toEqual([
			["Hole", "1", "2", "3"],
			["Tee", "G", "W", "W"],
			["Hcp", "8", "12", "18"],
		])
		expect(saved).toMatch(/^\| ?-+/m)
	})

	it("keeps links, registering the link extension once", () => {
		const warn = jest.spyOn(console, "warn").mockImplementation(() => {})

		expect(roundTrip("See the [rules](https://bhmc.org/policies).")).toBe(
			"See the [rules](https://bhmc.org/policies).",
		)
		expect(warn).not.toHaveBeenCalledWith(expect.stringContaining("Duplicate extension names"))
		warn.mockRestore()
	})

	it("keeps the text around the table", () => {
		const saved = roundTrip(coursePage)

		expect(saved).toContain("Gold White Rating: **67.9**")
		expect(saved).toContain("Total Yards: **5805**")
	})
})
