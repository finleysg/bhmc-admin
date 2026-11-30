import { keepLineEndings } from "../text"

describe("keepLineEndings", () => {
	it("keeps the stored text when only the line endings differ", () => {
		expect(keepLineEndings("a\n\nb", "a\r\n\r\nb")).toBe("a\n\nb")
		expect(keepLineEndings("a\r\nb", "a\nb")).toBe("a\r\nb")
	})

	it("takes the submitted text when the words differ", () => {
		expect(keepLineEndings("a\nb", "a\r\nc")).toBe("a\r\nc")
	})

	it("handles a missing value", () => {
		expect(keepLineEndings<string | null>(null, "a")).toBe("a")
		expect(keepLineEndings<string | null>("a", null)).toBeNull()
	})
})
