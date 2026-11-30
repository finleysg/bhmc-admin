import {
	apiListQuery,
	detailHref,
	listHref,
	listSearch,
	parseListParams,
	returnPath,
} from "../list-params"

describe("parseListParams", () => {
	it("reads the search, declared filters, page, and page size", () => {
		expect(
			parseListParams({ q: " finley ", season: "2026", other: "x", page: "2", pageSize: "50" }, [
				"season",
			]),
		).toEqual({ q: "finley", page: 2, pageSize: 50, filters: { season: "2026" } })
	})

	it("falls back to the defaults for missing or bad values", () => {
		expect(parseListParams({ page: "0", pageSize: "30" })).toEqual({
			q: "",
			page: 1,
			pageSize: 25,
			filters: {},
		})
		expect(parseListParams({ page: ["3", "4"] }).page).toBe(3)
	})
})

describe("listSearch and listHref", () => {
	const params = parseListParams({ q: "a b", season: "2026", page: "2" }, ["season"])

	it("leaves out defaults", () => {
		expect(listSearch(parseListParams({}))).toBe("")
		expect(listSearch(params)).toBe("?q=a+b&season=2026&page=2")
	})

	it("links to another page, keeping the filters", () => {
		expect(listHref("/club/aces", params, { page: 3 })).toBe("/club/aces?q=a+b&season=2026&page=3")
		expect(listHref("/club/aces", params, { page: 1, pageSize: 50 })).toBe(
			"/club/aces?q=a+b&season=2026&pageSize=50",
		)
	})
})

describe("apiListQuery", () => {
	it("always sends the page and page size", () => {
		expect(apiListQuery(parseListParams({}))).toBe("?page=1&pageSize=25")
		expect(apiListQuery(parseListParams({ q: "x", season: "2026" }, ["season"]))).toBe(
			"?page=1&pageSize=25&q=x&season=2026",
		)
	})
})

describe("returnPath", () => {
	it("returns to the list the detail page was opened from", () => {
		expect(returnPath("/club/aces?season=2026&page=2", "/club/aces")).toBe(
			"/club/aces?season=2026&page=2",
		)
	})

	it.each([
		["missing", undefined],
		["another page", "/club/board"],
		["another site", "//evil.example/club/aces"],
		["a look-alike path", "/club/aces-evil"],
	])("falls back to the list when returnTo is %s", (_, value) => {
		expect(returnPath(value, "/club/aces")).toBe("/club/aces")
	})
})

describe("detailHref", () => {
	it("carries the list's address", () => {
		expect(detailHref("/club/aces/3", "/club/aces?page=2")).toBe(
			"/club/aces/3?returnTo=%2Fclub%2Faces%3Fpage%3D2",
		)
	})
})
