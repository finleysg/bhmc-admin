import type { GgMember } from "../../api-data"
import { planRosterSync, rosterPlanId, type RosterEntry } from "../roster-sync-plan"

function entry(
	slotId: number,
	playerId: number,
	overrides: Partial<RosterEntry> = {},
): RosterEntry {
	const name = `Player ${playerId}`
	return {
		slotId,
		playerId,
		ghin: `00${playerId}00`,
		name,
		slotGgId: null,
		payload: {
			external_id: slotId,
			first_name: "Player",
			last_name: String(playerId),
			email: `p${playerId}@example.com`,
			gender: "M",
			handicap_network_id: `00${playerId}00`,
			rounds: ["r1"],
			custom_fields: {
				bhmc_player_id: String(playerId),
				bhmc_team: "North-4:00 PM",
				bhmc_skins: "10",
			},
		},
		...overrides,
	}
}

/** The Golf Genius member an entry would produce once synced. */
function memberFor(e: RosterEntry, id: string, overrides: Partial<GgMember> = {}): GgMember {
	return {
		id,
		name: e.name,
		email: e.payload.email,
		first_name: e.payload.first_name,
		last_name: e.payload.last_name,
		event_id: "ev",
		member_card_id: `card-${id}`,
		external_id: String(e.payload.external_id),
		handicap: {
			handicap_network_id: String(e.payload.handicap_network_id).replace(/^0+/, ""),
			handicap_index: "10.0",
			nine_hole_handicap_index: "",
		},
		custom_fields: { ...e.payload.custom_fields, "Entry Number": "1", Gender: "M" },
		...overrides,
	}
}

describe("planRosterSync", () => {
	it("adds players Golf Genius doesn't have", () => {
		const plan = planRosterSync([entry(1, 100)], [])

		expect(plan.add.map((a) => a.slotId)).toEqual([1])
		expect(plan.update).toEqual([])
		expect(plan.remove).toEqual([])
	})

	it("leaves a player alone when nothing differs, so a rerun writes nothing", () => {
		const e = entry(1, 100)

		const plan = planRosterSync([e], [memberFor(e, "m1")])

		expect(plan.unchanged).toEqual([{ memberId: "m1", slotId: 1, slotGgId: null }])
		expect(plan.add).toEqual([])
		expect(plan.update).toEqual([])
	})

	it("updates a player when a custom field differs, naming the field", () => {
		const e = entry(1, 100)
		const member = memberFor(e, "m1")
		member.custom_fields.bhmc_skins = "0"

		const plan = planRosterSync([e], [member])

		expect(plan.update).toEqual([
			expect.objectContaining({ memberId: "m1", changes: ["bhmc_skins"] }),
		])
	})

	it("treats a custom field Golf Genius lost as a change", () => {
		const e = entry(1, 100)
		const member = memberFor(e, "m1")
		delete member.custom_fields.bhmc_team

		expect(planRosterSync([e], [member]).update[0].changes).toEqual(["bhmc_team"])
	})

	it("ignores case in email and leading zeros in GHIN", () => {
		const e = entry(1, 100)
		const member = memberFor(e, "m1", { email: "P100@EXAMPLE.COM" })

		expect(planRosterSync([e], [member]).unchanged).toHaveLength(1)
	})

	it("updates, not removes, a player who moved slots, matching him by player id", () => {
		const before = entry(1, 100)
		const moved = entry(9, 100)

		const plan = planRosterSync([moved], [memberFor(before, "m1")])

		expect(plan.remove).toEqual([])
		expect(plan.add).toEqual([])
		expect(plan.update).toEqual([
			expect.objectContaining({ memberId: "m1", slotId: 9, changes: ["external_id"] }),
		])
	})

	it("falls back to GHIN for a member sent without our player id", () => {
		const e = entry(1, 100)
		const member = memberFor(e, "m1", { external_id: null })
		delete member.custom_fields.bhmc_player_id

		const plan = planRosterSync([e], [member])

		expect(plan.update).toEqual([expect.objectContaining({ memberId: "m1" })])
		expect(plan.add).toEqual([])
	})

	it("removes members no registered player matches", () => {
		const kept = entry(1, 100)
		const dropped = entry(2, 200)

		const plan = planRosterSync([kept], [memberFor(kept, "m1"), memberFor(dropped, "m2")])

		expect(plan.remove).toEqual([{ memberId: "m2", name: "Player 200", externalId: "2" }])
	})

	it("ignores members Golf Genius already flags deleted", () => {
		const dropped = entry(2, 200)

		const plan = planRosterSync([], [memberFor(dropped, "m2", { deleted: true })])

		expect(plan.remove).toEqual([])
	})

	it("matches each member once: a slot match wins over another player's GHIN", () => {
		// Two players share a GHIN (data error); each still keeps its own slot's member.
		const a = entry(1, 100, { ghin: "555" })
		const b = entry(2, 200, { ghin: "555" })
		const memberA = memberFor(a, "mA")
		const memberB = memberFor(b, "mB")

		const plan = planRosterSync([b, a], [memberA, memberB])

		expect(plan.add).toEqual([])
		expect(plan.remove).toEqual([])
		const memberIds = [...plan.update, ...plan.unchanged].map((x) => [x.slotId, x.memberId])
		expect(memberIds).toEqual(
			expect.arrayContaining([
				[1, "mA"],
				[2, "mB"],
			]),
		)
	})

	it("keeps a player's own member when he moves into a dropped player's slot", () => {
		// B was exported at slot 2 and dropped; A (exported at slot 1) then moved into slot 2.
		const a = entry(1, 100)
		const b = entry(2, 200)
		const memberA = memberFor(a, "mA")
		const memberB = memberFor(b, "mB")
		const aMoved = entry(2, 100)

		const plan = planRosterSync([aMoved], [memberA, memberB])

		expect(plan.update).toEqual([
			expect.objectContaining({ memberId: "mA", slotId: 2, changes: ["external_id"] }),
		])
		expect(plan.remove).toEqual([expect.objectContaining({ memberId: "mB" })])
	})

	it("never gives a player another player's member, even on his slot or GHIN", () => {
		const b = entry(2, 200, { ghin: "555" })
		const memberB = memberFor(b, "mB")
		const newcomer = entry(2, 300, { ghin: "555" })

		const plan = planRosterSync([newcomer], [memberB])

		expect(plan.add).toEqual([expect.objectContaining({ playerId: 300 })])
		expect(plan.remove).toEqual([expect.objectContaining({ memberId: "mB" })])
	})

	it("handles members without an email or GHIN (hand entries)", () => {
		const stray = memberFor(entry(5, 500), "m5", {
			email: null,
			external_id: "spike-5",
			handicap: { handicap_network_id: null, handicap_index: "11.0", nine_hole_handicap_index: "" },
		})
		delete stray.custom_fields.bhmc_player_id

		const plan = planRosterSync([entry(1, 100)], [stray])

		expect(plan.add).toHaveLength(1)
		expect(plan.remove).toEqual([expect.objectContaining({ memberId: "m5" })])
	})
})

describe("rosterPlanId", () => {
	it("is the same for the same writes and differs when they change", () => {
		const e = entry(1, 100)
		const dropped = entry(2, 200)
		const roster = [memberFor(e, "m1"), memberFor(dropped, "m2")]

		const first = rosterPlanId(planRosterSync([e], roster))
		const again = rosterPlanId(planRosterSync([e], roster))
		const withNewPlayer = rosterPlanId(planRosterSync([e, entry(3, 300)], roster))

		expect(again).toBe(first)
		expect(withNewPlayer).not.toBe(first)
	})

	it("changes when a different player is added in the same slot", () => {
		const pat = rosterPlanId(planRosterSync([entry(5, 500)], []))
		const lee = rosterPlanId(planRosterSync([entry(5, 600)], []))

		expect(lee).not.toBe(pat)
	})

	it("changes when an update writes a different value to the same field", () => {
		const e = entry(1, 100)
		const member = memberFor(e, "m1")
		member.custom_fields.bhmc_skins = "0"
		const skins10 = rosterPlanId(planRosterSync([e], [member]))

		const e20 = entry(1, 100)
		e20.payload.custom_fields.bhmc_skins = "20"
		const skins20 = rosterPlanId(planRosterSync([e20], [member]))

		expect(skins20).not.toBe(skins10)
	})
})
