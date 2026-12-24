import {
	closeoutApplies,
	closeoutSteps,
	isScrambleOrShamble,
	skinsWarning,
	type CloseoutSnapshot,
} from "../closeout"

const run = (at: string, details: unknown = { totalProcessed: 10, errors: [] }) => ({
	at,
	details: JSON.stringify(details),
})

/** A weeknight that awards points, played on 2026-12-10, with nothing imported yet. */
function played(overrides: Partial<CloseoutSnapshot> = {}): CloseoutSnapshot {
	return {
		event: {
			id: 721,
			name: "Individual LG/LN",
			eventType: "N",
			status: "S",
			startType: "TT",
			startDate: "2026-12-10",
		},
		tournamentFormats: ["stroke", "points", "skins", "user_scored"],
		runs: {},
		failures: {},
		pendingPayouts: 0,
		skins: { paidOut: 0, collected: 0, direct: 0 },
		resultsPostedAt: null,
		resultsPdf: false,
		...overrides,
	}
}

const keys = (s: CloseoutSnapshot) => closeoutSteps(s).map((x) => x.key)
const states = (s: CloseoutSnapshot) =>
	Object.fromEntries(closeoutSteps(s).map((x) => [x.key, x.state]))
const step = (s: CloseoutSnapshot, key: string) => closeoutSteps(s).find((x) => x.key === key)!

describe("isScrambleOrShamble", () => {
	it("matches the scramble and shamble weeknights by name", () => {
		expect(isScrambleOrShamble("4 Man Scramble")).toBe(true)
		expect(isScrambleOrShamble("5 Man Step Aside Scramble")).toBe(true)
		expect(isScrambleOrShamble("3 of 5 Shamble")).toBe(true)
		expect(isScrambleOrShamble("3 Ball Fivesome")).toBe(false)
		expect(isScrambleOrShamble("Individual LG/LN")).toBe(false)
	})
})

describe("skinsWarning", () => {
	const check = (eventType: string, paidOut: number, collected: number, direct = 0) =>
		skinsWarning({ event: { ...played().event, eventType }, skins: { paidOut, collected, direct } })

	it("flags a weeknight paying out more than it collected, past rounding", () => {
		expect(check("N", 2182, 1110)).toContain("$2,182.00, but players paid $1,110.00")
		expect(check("N", 1926, 1920)).toBeNull()
		expect(check("N", 1174, 1220)).toBeNull()
	})

	it("allows other events for unrecorded cash, but not double", () => {
		expect(check("W", 998, 660)).toBeNull()
		expect(check("W", 2000, 1000)).toContain("collected in cash")
	})

	it("flags payouts with no fees recorded, and nothing when there are no skins", () => {
		expect(check("O", 268, 0)).toContain("no skins fees are recorded")
		expect(check("N", 0, 0)).toBeNull()
	})

	it("points to direct payments, which may explain it, without counting them", () => {
		expect(check("O", 268, 0, 300)).toContain("Direct payments of $300.00 are also recorded")
		expect(check("N", 1926, 1920, 300)).toBeNull()
	})

	it("is on the import results and close steps", () => {
		const s = played({ skins: { paidOut: 2182, collected: 1110, direct: 0 } })
		expect(
			closeoutSteps(s)
				.filter((x) => x.warnings.length > 0)
				.map((x) => x.key),
		).toEqual(["import-results", "close"])
	})
})

describe("closeoutApplies", () => {
	it("applies to an event played in Golf Genius from its first day of play", () => {
		const e = played().event
		expect(closeoutApplies(e, "2026-12-09")).toBe(false)
		expect(closeoutApplies(e, "2026-12-10")).toBe(true)
		expect(closeoutApplies(e, "2027-03-01")).toBe(true)
	})

	it("doesn't apply to a canceled event or one not played in Golf Genius", () => {
		expect(closeoutApplies({ ...played().event, status: "C" }, "2026-12-11")).toBe(false)
		expect(closeoutApplies({ ...played().event, eventType: "R" }, "2026-12-11")).toBe(false)
		expect(closeoutApplies({ ...played().event, startType: "NA" }, "2026-12-11")).toBe(false)
	})
})

describe("closeoutSteps", () => {
	it("lists every import for a regular weeknight that awards points", () => {
		expect(keys(played())).toEqual([
			"import-scores",
			"import-points",
			"import-results",
			"import-low-scores",
			"import-champions",
			"close",
		])
		expect(new Set(Object.values(states(played())))).toEqual(new Set(["todo"]))
	})

	it("leaves out scores and low scores for scrambles and shambles", () => {
		const shamble = played({ event: { ...played().event, name: "3 of 5 Shamble" } })
		expect(keys(shamble)).toEqual(["import-points", "import-results", "import-champions", "close"])
	})

	it("leaves out scores and low scores for events other than weeknights", () => {
		const major = played({
			event: { ...played().event, eventType: "W", name: "Club Championship" },
		})
		expect(keys(major)).not.toContain("import-scores")
		expect(keys(major)).not.toContain("import-low-scores")
	})

	it("leaves out points when the event has no points tournament", () => {
		const scramble = played({
			event: { ...played().event, name: "5 Man Step Aside Scramble" },
			tournamentFormats: ["stroke", "user_scored"],
		})
		expect(keys(scramble)).toEqual(["import-results", "import-champions", "close"])
	})

	it("marks each step done from its last completed run", () => {
		const s = played({
			runs: {
				"Import Scores": run("2026-12-11T02:00:00.000Z", { totalProcessed: 270, errors: [] }),
				"Import Points": run("2026-12-11T02:01:00.000Z"),
				"Import Results": run("2026-12-11T02:02:00.000Z"),
				"Import Low Scores": run("2026-12-11T02:03:00.000Z", { East: 0, North: 1, West: 0 }),
				"Import Champions": run("2026-12-11T02:04:00.000Z", { championsCreated: 28, errors: [] }),
				"Close Event": run("2026-12-12T15:00:00.000Z", { success: true }),
			},
		})
		expect(new Set(Object.values(states(s)))).toEqual(new Set(["done"]))
		expect(step(s, "import-scores").doneAt).toBe("2026-12-11T02:00:00.000Z")
		expect(step(s, "import-scores").detail).toBe("270 imported.")
		expect(step(s, "import-low-scores").detail).toBe("1 new low score.")
		expect(step(s, "import-champions").detail).toBe("28 champions.")
	})

	it("reports a completed run's errors", () => {
		const s = played({
			runs: {
				"Import Results": run("2026-12-11T02:02:00.000Z", {
					totalProcessed: 120,
					errors: [{ itemName: "Net LG/LN - East", error: "no purse" }, { error: "timeout" }],
				}),
			},
		})
		expect(step(s, "import-results").detail).toBe("120 imported, 2 errors.")
		expect(step(s, "import-results").errors).toEqual(["Net LG/LN - East: no purse", "timeout"])
		expect(step(s, "import-scores").errors).toEqual([])
	})

	it("lists champion errors, which are logged as plain messages", () => {
		const s = played({
			runs: {
				"Import Champions": run("2026-12-11T02:04:00.000Z", {
					championsCreated: 27,
					errors: ["Error loading winners for tournament Net LG/LN - East"],
				}),
			},
		})
		expect(step(s, "import-champions").errors).toEqual([
			"Error loading winners for tournament Net LG/LN - East",
		])
	})

	it("marks low scores stale when scores were imported again after them", () => {
		const s = played({
			runs: {
				"Import Low Scores": run("2026-12-11T02:03:00.000Z", { East: 0 }),
				"Import Scores": run("2026-12-11T03:00:00.000Z"),
			},
		})
		expect(states(s)["import-low-scores"]).toBe("stale")
	})

	it("marks champions stale when results were imported again after them", () => {
		const s = played({
			runs: {
				"Import Champions": run("2026-12-11T02:04:00.000Z", { championsCreated: 28, errors: [] }),
				"Import Results": run("2026-12-11T03:00:00.000Z"),
			},
		})
		expect(states(s)["import-champions"]).toBe("stale")
	})

	it("marks the close stale when results are waiting for it again", () => {
		const s = played({
			runs: { "Close Event": run("2026-12-12T15:00:00.000Z", { success: true }) },
			pendingPayouts: 4,
		})
		expect(states(s).close).toBe("stale")
		expect(step(s, "close").detail).toContain("4 results")
	})

	it("adds Post the results before closing when the PDF is made here", () => {
		expect(keys(played({ resultsPdf: true })).slice(-2)).toEqual(["post-results", "close"])
		expect(keys(played())).not.toContain("post-results")
	})

	it("marks the results posted, and stale when results are imported after posting", () => {
		const posted = played({
			resultsPdf: true,
			resultsPostedAt: "2026-12-11T03:00:00.000Z",
			runs: { "Import Results": run("2026-12-11T02:02:00.000Z") },
		})
		expect(states(posted)["post-results"]).toBe("done")

		const reimported = played({
			...posted,
			runs: { "Import Results": run("2026-12-11T04:00:00.000Z") },
		})
		expect(states(reimported)["post-results"]).toBe("stale")
	})

	it("reports a run that failed after the last one that completed", () => {
		const s = played({
			runs: { "Import Results": run("2026-12-11T02:02:00.000Z") },
			failures: {
				"Import Results": { at: "2026-12-11T05:00:00.000Z", message: "Golf Genius timed out" },
			},
		})
		expect(step(s, "import-results").state).toBe("done")
		expect(step(s, "import-results").failed).toEqual({
			at: "2026-12-11T05:00:00.000Z",
			message: "Golf Genius timed out",
		})
		expect(step(s, "import-scores").failed).toBeNull()
	})
})
