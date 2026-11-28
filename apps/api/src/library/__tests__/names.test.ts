import { invalidName, keepBothName, normalizeName, normalizeTagNames } from "../names"

describe("normalizeTagNames", () => {
	it("trims, collapses spaces, drops blanks, and dedupes ignoring case", () => {
		expect(normalizeTagNames(["  Board   minutes ", "board MINUTES", "", "   ", "2026"])).toEqual([
			"Board minutes",
			"2026",
		])
	})
})

describe("keepBothName", () => {
	it("adds the first free (n) before the extension, ignoring case", () => {
		expect(keepBothName("Minutes.pdf", ["minutes.pdf"], 255)).toBe("Minutes (2).pdf")
		expect(keepBothName("Minutes.pdf", ["Minutes.pdf", "MINUTES (2).PDF"], 255)).toBe(
			"Minutes (3).pdf",
		)
		expect(keepBothName("README", ["README"], 255)).toBe("README (2)")
	})

	it("shortens the stem so the name still fits", () => {
		const long = `${"a".repeat(251)}.pdf`
		const both = keepBothName(long, [long], 255)
		expect(both).toHaveLength(255)
		expect(both).toBe(`${"a".repeat(247)} (2).pdf`)
		expect(keepBothName(long, [long, both], 255)).toBe(`${"a".repeat(247)} (3).pdf`)
	})
})

describe("names", () => {
	it("normalizes whitespace", () => {
		expect(normalizeName("  a   b ")).toBe("a b")
	})

	it("refuses blank, long, and path-like names", () => {
		expect(invalidName("", 10)).toBe("Enter a name")
		expect(invalidName("x".repeat(11), 10)).toMatch(/at most 10/)
		expect(invalidName("a/b", 10)).toMatch(/cannot contain/)
		expect(invalidName("Budget", 10)).toBeNull()
	})
})
