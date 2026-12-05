import type { ContentStack, ContentTable } from "pdfmake/interfaces"

import {
	courseOf,
	tint,
	resultsPdfDocument,
	resultsPdfLayout,
	type PdfResultRow,
	type PdfTournament,
	type ResultsPdfInput,
	type ResultsPdfLayout,
} from "../results-pdf"

const COURSES = ["East", "North", "West"]

const row = (overrides: Partial<PdfResultRow> = {}): PdfResultRow => ({
	flight: "Flight 1",
	position: 1,
	playerName: "Pat Smith",
	score: 36,
	amount: 41,
	summary: null,
	teamId: null,
	...overrides,
})

const t = (
	name: string,
	format: string,
	isNet = false,
	rows: PdfResultRow[] = [row()],
): PdfTournament => ({ name, format, isNet, rows })

/** An individual weeknight like May 13, 2026 (Individual LG/LN). */
function weeknight(overrides: Partial<ResultsPdfInput> = {}): ResultsPdfInput {
	return {
		event: { name: "Individual LG/LN", startDate: "2026-05-13", eventType: "N", teamSize: 1 },
		courses: COURSES,
		courseColors: { East: "#bd0429", North: "#100bb3", West: null },
		tournaments: COURSES.flatMap((c) => [
			t(`Gross LG/LN - ${c}`, "stroke"),
			t(`Net LG/LN - ${c}`, "stroke", true),
			t(`Gross Points - ${c}`, "points"),
			t(`Gross Skins 1 - ${c}`, "skins"),
			t(`Net Skins 1 - ${c}`, "skins", true),
			t(`3 ${c} Proxy`, "user_scored"),
		]),
		...overrides,
	}
}

const laidOut = (input: ResultsPdfInput) => {
	const layout = resultsPdfLayout(input)
	if ("reason" in layout) throw new Error(layout.reason)
	return layout
}

describe("courseOf", () => {
	it("finds the course a tournament names, or its initial after a hole number", () => {
		expect(courseOf("Gross LG/LN - East", COURSES)).toBe("East")
		expect(courseOf("Net Skins 2 - West", COURSES)).toBe("West")
		expect(courseOf("6 North Proxy", COURSES)).toBe("North")
		expect(courseOf("3E Proxy", COURSES)).toBe("East")
		expect(courseOf("8W Proxy", COURSES)).toBe("West")
	})

	it("is null when no course or more than one matches", () => {
		expect(courseOf("Overall", COURSES)).toBeNull()
		expect(courseOf("East vs West", COURSES)).toBeNull()
	})
})

describe("resultsPdfLayout", () => {
	it("lays out each course with gross beside net, skins, and proxies; points are left out", () => {
		const layout = laidOut(weeknight())

		expect(layout.title).toBe("May 13, 2026 - Individual LG/LN Results")
		expect(layout.courses.map((c) => c.course)).toEqual(COURSES)
		const east = layout.courses[0]
		expect(east.scoring.map((p) => [p.gross?.name, p.net?.name])).toEqual([
			["Gross LG/LN - East", "Net LG/LN - East"],
		])
		expect(east.skins.map((p) => [p.gross?.name, p.net?.name])).toEqual([
			["Gross Skins 1 - East", "Net Skins 1 - East"],
		])
		expect(east.proxies).toEqual([{ name: "3 East Proxy", playerName: "Pat Smith", amount: 41 }])
	})

	it("keeps each pair of scoring tournaments, and a tournament with no partner", () => {
		const layout = laidOut(
			weeknight({
				courses: ["East"],
				tournaments: [
					t("Gross 3 of 5 - East", "stroke"),
					t("Net 3 of 5 - East", "stroke", true),
					t("4 of 5 Stableford Gross - East", "stableford"),
					t("4 of 5 Stableford Net - East", "stableford", true),
					t("Chicago 19 - East", "quota", true),
				],
			}),
		)
		expect(
			layout.courses[0].scoring.map((p) => [p.gross?.name ?? null, p.net?.name ?? null]),
		).toEqual([
			["Gross 3 of 5 - East", "Net 3 of 5 - East"],
			["4 of 5 Stableford Gross - East", "4 of 5 Stableford Net - East"],
			[null, "Chicago 19 - East"],
		])
	})

	it("leaves the Overall tournament out", () => {
		const input = weeknight()
		input.tournaments.push(t("Overall", "stroke", true))
		expect("reason" in resultsPdfLayout(input)).toBe(false)
	})

	it.each([
		["a major", { eventType: "W" }, /weeknight/],
		["a scramble", { name: "4 Man Scramble" }, /scrambles/],
	])("doesn't make one for %s", (_, event, reason) => {
		const layout = resultsPdfLayout(weeknight({ event: { ...weeknight().event, ...event } }))
		expect(layout).toEqual({ reason: expect.stringMatching(reason) as string })
	})

	it("says which tournaments don't name a course", () => {
		const input = weeknight()
		input.tournaments.push(t("Long Drive", "user_scored"))
		expect(resultsPdfLayout(input)).toEqual({
			reason: expect.stringContaining("Long Drive") as string,
		})
	})
})

describe("resultsPdfDocument", () => {
	/** The rows of the first scoring table on a course's page. */
	function scoringRows(layout: ResultsPdfLayout) {
		const doc = resultsPdfDocument(layout)
		const page = (doc.content as ContentStack[])[0]
		const pair = page.stack[2] as { columns: ContentStack[] }
		return (pair.columns[0].stack[1] as ContentTable).table.body
	}

	it("puts each course on its own page", () => {
		const doc = resultsPdfDocument(laidOut(weeknight()))
		const pages = doc.content as { pageBreak?: string }[]
		expect(pages.map((p) => p.pageBreak ?? null)).toEqual([null, "before", "before"])
	})

	it("shows a flight on its first row only, with a gap before the next flight", () => {
		const rows = [
			row({ position: 1 }),
			row({ position: 2 }),
			row({ flight: "Flight 2", position: 1 }),
		]
		const layout = laidOut(
			weeknight({
				courses: ["East"],
				tournaments: [t("Gross LG/LN - East", "stroke", false, rows)],
			}),
		)

		const body = scoringRows(layout).slice(1) as { text: string; margin: number[] }[][]
		expect(body.map((r) => r[0].text)).toEqual(["Flight 1", "", "Flight 2"])
		expect(body.map((r) => r[0].margin[1])).toEqual([0, 0, 6])
		expect(body[0][4].text).toBe("$41.00")
	})
})

describe("course colors", () => {
	it("tints a course's color for its heading bands", () => {
		expect(tint("#bd0429")).toBe("#efc0ca")
		expect(tint("#000000", 0.5)).toBe("#808080")
	})

	it("colors each course's name and bands, with a default for a course without a color", () => {
		const doc = resultsPdfDocument(laidOut(weeknight()))
		const pages = doc.content as ContentStack[]
		const heading = (i: number) => pages[i].stack[1] as { text: string; color: string }
		const bandFill = (i: number) => {
			const pair = pages[i].stack[2] as { columns: ContentStack[] }
			const band = pair.columns[0].stack[0] as ContentTable
			return (band.table.body[0][0] as { fillColor: string }).fillColor
		}

		expect(heading(0)).toMatchObject({ text: "East", color: "#bd0429" })
		expect(bandFill(0)).toBe(tint("#bd0429"))
		expect(heading(1).color).toBe("#100bb3")
		expect(heading(2).color).toBe("#2f8f7a")
	})
})

describe("proxies", () => {
	it("sit in the left half, in the skins table's columns", () => {
		const doc = resultsPdfDocument(laidOut(weeknight()))
		const page = (doc.content as ContentStack[])[0]
		const proxies = page.stack.at(-1) as { columns: [ContentTable, { text: string }] }

		expect(proxies.columns[1]).toEqual({ text: "" })
		const skins = (page.stack[3] as { columns: ContentStack[] }).columns[0].stack[1] as ContentTable
		expect(proxies.columns[0].table.widths).toEqual(skins.table.widths)
		const [, row] = proxies.columns[0].table.body as { text?: string; colSpan?: number }[][]
		expect(row[0]).toEqual({ text: "3 East Proxy", colSpan: 2 })
		expect(row[2]).toBe("Pat Smith")
	})
})

describe("team events", () => {
	const team = (position: number, teamId: string, playerName: string) =>
		row({ flight: null, position, teamId, playerName })

	function teamRows(rows: PdfResultRow[]) {
		const layout = laidOut(
			weeknight({
				event: { ...weeknight().event, name: "2 Man Best Ball", teamSize: 2 },
				courses: ["East"],
				tournaments: [t("Gross 2-Man Best Ball - East", "stroke", false, rows)],
			}),
		)
		const page = (resultsPdfDocument(layout).content as ContentStack[])[0]
		const pair = page.stack[2] as { columns: ContentStack[] }
		return (pair.columns[0].stack[1] as ContentTable).table
	}

	it("has no Flight column when no result has a flight", () => {
		const table = teamRows([team(1, "a", "TJ Tosel"), team(1, "a", "Todd Fenwick")])
		expect((table.body[0] as { text: string }[]).map((c) => c.text)).toEqual([
			"Pos",
			"Player",
			"Score",
			"Amount",
		])
		expect(table.widths).toHaveLength(4)
	})

	it("leaves a gap before each new team", () => {
		const table = teamRows([
			team(1, "a", "TJ Tosel"),
			team(1, "a", "Todd Fenwick"),
			team(2, "b", "Avery Lehman"),
			team(2, "b", "Travis Hess"),
		])
		const rows = table.body.slice(1) as { text: string; margin: number[] }[][]
		expect(rows.map((r) => [r[1].text, r[1].margin[1]])).toEqual([
			["TJ Tosel", 0],
			["Todd Fenwick", 0],
			["Avery Lehman", 6],
			["Travis Hess", 0],
		])
	})
})
