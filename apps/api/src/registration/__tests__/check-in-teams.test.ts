import { teamsOf, type TeamMember } from "../check-in/teams"

const member = (playerId: number, registrationId: number, slot: number): TeamMember => ({
	slotId: playerId * 10,
	registrationId,
	slot,
	playerId,
})
/** Each team once, as player ids. */
const teams = (members: TeamMember[], teeSheet: number[][] = [], size = 2) =>
	[...new Set(teamsOf(members, teeSheet, size).values())].map((t) => t.map((m) => m.playerId))

describe("teamsOf", () => {
	it("makes players who signed up together a team, and four of them two teams in order", () => {
		expect(teams([member(1, 1, 0), member(2, 1, 1)])).toEqual([[1, 2]])
		expect(teams([member(4, 1, 3), member(1, 1, 0), member(3, 1, 2), member(2, 1, 1)])).toEqual([
			[1, 2],
			[3, 4],
		])
	})

	it("keeps pairs together when they start at an odd place in a partly filled tee time", () => {
		expect(teams([member(1, 1, 3), member(2, 1, 4)])).toEqual([[1, 2]])
		expect(teams([1, 2, 3, 4].map((id) => member(id, 1, id)))).toEqual([
			[1, 2],
			[3, 4],
		])
	})

	it("keeps teams by position when a player has dropped", () => {
		expect(teams([member(2, 1, 1), member(3, 1, 2), member(4, 1, 3)])).toEqual([[2], [3, 4]])
	})

	it("pairs in order when an admin added everyone at position 0", () => {
		expect(teams([1, 2, 3, 4].map((id) => member(id, 1, 0)))).toEqual([
			[1, 2],
			[3, 4],
		])
	})

	it("finds partners who signed up separately beside a full team on the tee sheet", () => {
		const players = [member(1, 1, 0), member(2, 1, 1), member(3, 2, 0), member(4, 3, 0)]
		expect(teams(players, [[1, 3, 2, 4]])).toEqual([
			[1, 2],
			[3, 4],
		])
	})

	it("doesn't guess when four singles, or one, are in a group", () => {
		const singles = [1, 2, 3, 4].map((id) => member(id, id, 0))
		expect(teams(singles, [[1, 2, 3, 4]])).toEqual([[1], [2], [3], [4]])
		expect(teams([member(1, 1, 0)], [[1, 99]])).toEqual([[1]])
	})
})
