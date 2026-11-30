import { BadRequestException } from "@nestjs/common"

import { parsePaging, searchTerm, toPage } from "../paging"

describe("parsePaging", () => {
	it("defaults to the first page of 25", () => {
		expect(parsePaging({})).toEqual({ page: 1, pageSize: 25, offset: 0 })
		expect(parsePaging({ page: "", pageSize: "" })).toEqual({ page: 1, pageSize: 25, offset: 0 })
	})

	it("turns a page into an offset", () => {
		expect(parsePaging({ page: "3", pageSize: "50" })).toEqual({
			page: 3,
			pageSize: 50,
			offset: 100,
		})
	})

	it.each([
		["page 0", { page: "0" }],
		["a fractional page", { page: "1.5" }],
		["a page size not offered", { pageSize: "30" }],
		["a page size that isn't a number", { pageSize: "all" }],
	])("refuses %s", (_, query) => {
		expect(() => parsePaging(query)).toThrow(BadRequestException)
	})
})

describe("toPage", () => {
	it("wraps a page of items with the total", () => {
		expect(toPage(["a"], 26, { page: 2, pageSize: 25, offset: 25 })).toEqual({
			items: ["a"],
			total: 26,
			page: 2,
			pageSize: 25,
		})
	})
})

describe("searchTerm", () => {
	it("trims, and treats blank as no search", () => {
		expect(searchTerm("  finley ")).toBe("finley")
		expect(searchTerm("   ")).toBeUndefined()
		expect(searchTerm(undefined)).toBeUndefined()
	})
})
