import {
	diffTeesheet,
	playApplies,
	playFindings,
	preparationSteps,
	type PlaySnapshot,
	type TeesheetPlace,
} from "../play"

const none = { drops: 0, moves: 0, fees: 0 }

/** A weeknight prepared the evening registration closed: synced, imported, documents posted. */
function prepared(overrides: Partial<PlaySnapshot> = {}): PlaySnapshot {
	return {
		event: {
			id: 721,
			eventType: "N",
			status: "S",
			startType: "TT",
			startDate: "2026-12-10",
			rounds: 1,
			prioritySignupStart: "2026-12-03T19:00:00.000Z",
			signupStart: "2026-12-03T20:00:00.000Z",
		},
		ggId: "9001",
		rounds: [{ roundNumber: 1, tournaments: 31 }],
		lastSyncEvent: { at: "2026-12-03T21:46:00.000Z", details: null },
		lastRosterSync: { at: "2026-12-03T21:47:00.000Z", details: null },
		lastTeesheetImport: { at: "2026-12-09T02:00:00.000Z", details: '{"errors":[]}' },
		registeredPlayers: 8,
		changesSinceRosterSync: none,
		changesSinceTeesheetImport: none,
		pairings: { players: 8, missingTeeTime: 0 },
		documents: { teeSheetAt: "2026-12-09T02:10:00.000Z", flights: 3 },
		...overrides,
	}
}

const codes = (s: PlaySnapshot) => playFindings(s).map((f) => `${f.severity}:${f.code}`)
const states = (s: PlaySnapshot) =>
	Object.fromEntries(preparationSteps(s).map((x) => [x.key, x.state]))

describe("playApplies", () => {
	const now = new Date("2026-12-05T18:00:00Z")

	it("applies to a weeknight from registration opening through its day of play", () => {
		const e = prepared().event
		expect(playApplies(e, now, "2026-12-05")).toBe(true)
		expect(playApplies(e, now, "2026-12-10")).toBe(true)
		expect(playApplies(e, now, "2026-12-11")).toBe(false)
		expect(playApplies(e, new Date("2026-12-01T00:00:00Z"), "2026-12-01")).toBe(false)
	})

	it("runs through the last day of a multi-round event", () => {
		const e = { ...prepared().event, rounds: 2 }
		expect(playApplies(e, now, "2026-12-11")).toBe(true)
		expect(playApplies(e, now, "2026-12-12")).toBe(false)
	})

	it("doesn't apply to events not played in Golf Genius, or canceled ones", () => {
		const e = prepared().event
		expect(playApplies({ ...e, eventType: "R" }, now, "2026-12-05")).toBe(false)
		expect(playApplies({ ...e, startType: "NA" }, now, "2026-12-05")).toBe(false)
		expect(playApplies({ ...e, status: "C" }, now, "2026-12-05")).toBe(false)
	})
})

describe("Ready to Play", () => {
	it("has nothing to report for a prepared event", () => {
		expect(codes(prepared())).toEqual([])
		expect(states(prepared())).toEqual({
			link: "done",
			"sync-roster": "done",
			"golf-genius-setup": "done",
			"import-teesheet": "done",
			documents: "done",
		})
	})

	it("blocks on an event not linked to Golf Genius, and stops there", () => {
		expect(codes(prepared({ ggId: null }))).toEqual(["blocking:play-not-linked"])
	})

	it("walks a fresh event through each step", () => {
		const fresh = prepared({
			lastRosterSync: null,
			lastTeesheetImport: null,
			pairings: { players: 0, missingTeeTime: 0 },
			documents: { teeSheetAt: null, flights: 0 },
		})

		expect(codes(fresh)).toEqual([
			"blocking:play-roster-not-synced",
			"blocking:play-teesheet-not-imported",
			"blocking:play-teesheet-document-missing",
			"warning:play-flights-document-missing",
		])
		expect(states(fresh)).toMatchObject({
			"sync-roster": "todo",
			"golf-genius-setup": "todo",
			"import-teesheet": "todo",
			documents: "todo",
		})
	})

	it("warns about late drops and skins since the roster sync, naming them", () => {
		const late = prepared({ changesSinceRosterSync: { drops: 2, moves: 0, fees: 3 } })

		const finding = playFindings(late).find((f) => f.code === "play-roster-changed")
		expect(finding?.severity).toBe("warning")
		expect(finding?.what).toContain("2 drops, 3 fee changes (such as skins)")
		expect(states(late)["sync-roster"]).toBe("stale")
	})

	it("calls out a tee sheet changed in Golf Genius since the import, as a warning", () => {
		const moved = prepared({
			liveTeesheet: { moved: ["Cary Abraham"], added: [], removed: ["Topher Baron"] },
		})

		const finding = playFindings(moved).find((f) => f.code === "play-teesheet-differs")
		expect(finding).toMatchObject({ severity: "warning" })
		expect(finding?.what).toContain("moved: Cary Abraham; removed: Topher Baron")
		expect(states(moved)["import-teesheet"]).toBe("stale")
	})

	it("warns when registrations changed after the tee sheet import", () => {
		const s = prepared({ changesSinceTeesheetImport: { drops: 1, moves: 0, fees: 0 } })
		expect(codes(s)).toContain("warning:play-teesheet-registrations-changed")
	})

	it("blocks on groups Golf Genius has no tee time for", () => {
		const s = prepared({
			lastTeesheetImport: {
				at: "2026-12-09T02:00:00.000Z",
				details: JSON.stringify({
					errors: [
						{
							itemName: "Round 1",
							error: "2 of 5 pairing groups have no tee time assigned in Golf Genius",
						},
					],
				}),
			},
		})
		expect(codes(s)).toContain("blocking:play-teesheet-missing-times")
	})

	it("blocks when writes failed in the last roster sync, and keeps the step open", () => {
		const s = prepared({
			lastRosterSync: {
				at: "2026-12-03T21:47:00.000Z",
				details: JSON.stringify({
					created: 7,
					errors: [{ slotId: 5, error: "Add Pat Smith: ApiError: Request failed: 422" }],
				}),
			},
		})

		const finding = playFindings(s).find((f) => f.code === "play-roster-sync-failed")
		expect(finding?.severity).toBe("blocking")
		expect(finding?.what).toContain("Add Pat Smith")
		expect(states(s)["sync-roster"]).toBe("stale")
	})

	it("warns about players the tee sheet import couldn't place", () => {
		const s = prepared({
			lastTeesheetImport: {
				at: "2026-12-09T02:00:00.000Z",
				details: JSON.stringify({
					errors: [
						{ itemName: "Guest Golfer", error: "Missing player_id in custom_fields" },
						{ itemName: "Lee Jones", error: "Tee not found for gg_id 123" },
					],
				}),
			},
		})

		const finding = playFindings(s).find((f) => f.code === "play-teesheet-players-skipped")
		expect(finding?.severity).toBe("warning")
		expect(finding?.what).toContain("2 players")
		expect(finding?.what).toContain("Guest Golfer")
		expect(states(s)["import-teesheet"]).toBe("stale")
	})

	it("warns when the posted tee sheet is older than the last import", () => {
		const s = prepared({ documents: { teeSheetAt: "2026-12-08T00:00:00.000Z", flights: 3 } })
		expect(codes(s)).toEqual(["warning:play-teesheet-document-stale"])
	})

	it("warns about a round without tournaments", () => {
		const s = prepared({ rounds: [{ roundNumber: 1, tournaments: 0 }] })
		expect(playFindings(s)).toEqual([
			expect.objectContaining({ code: "play-round-without-tournaments", subject: "1" }),
		])
	})
})

describe("diffTeesheet", () => {
	const place = (
		playerId: number,
		name: string,
		groupGgid: string,
		teeTime = "2:00 PM",
	): TeesheetPlace => ({
		roundNumber: 1,
		playerId,
		name,
		groupGgid,
		teeTime,
	})

	it("finds nothing when Golf Genius matches the import", () => {
		const imported = [place(1, "Cary Abraham", "MFKVG3"), place(2, "Brian Blomquist", "MFKVG3")]
		expect(diffTeesheet(imported, [...imported])).toEqual({ moved: [], added: [], removed: [] })
	})

	it("names players who changed group or time, joined, or left", () => {
		const imported = [
			place(1, "Cary Abraham", "MFKVG3"),
			place(2, "Brian Blomquist", "MFKVG3"),
			place(3, "Topher Baron", "LA7Q9E", "2:18 PM"),
		]
		const live = [
			place(1, "Cary Abraham", "KT5Z44"),
			place(2, "Brian Blomquist", "MFKVG3", " 2:09 PM"),
			place(4, "Late Addition", "LA7Q9E", "2:18 PM"),
		]

		expect(diffTeesheet(imported, live)).toEqual({
			moved: ["Brian Blomquist", "Cary Abraham"],
			added: ["Late Addition"],
			removed: ["Topher Baron"],
		})
	})
})
