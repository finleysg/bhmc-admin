/** A registered player, as teams are worked out: their registration and place in it. */
export interface TeamMember {
	slotId: number
	registrationId: number
	/** Position in the registration, from 0. */
	slot: number
	playerId: number
}

/**
 * Each player's team, by slot id. Players who signed up together are teams in sign-up order (a
 * registration of four is two teams of two), as the public site offers team skins. Partners who
 * signed up separately are found on the tee sheet: when the players of a group without a full
 * team make exactly one team, they are it.
 */
export function teamsOf(
	members: TeamMember[],
	teeSheetGroups: number[][],
	teamSize: number,
): Map<number, TeamMember[]> {
	const teams = new Map<number, TeamMember[]>()
	const setTeam = (team: TeamMember[]) => team.forEach((m) => teams.set(m.slotId, team))

	const registrations = new Map<number, TeamMember[]>()
	for (const m of members) {
		registrations.set(m.registrationId, [...(registrations.get(m.registrationId) ?? []), m])
	}
	for (const group of registrations.values()) {
		const sorted = [...group].sort((a, b) => a.slot - b.slot || a.slotId - b.slotId)
		// Players an admin adds can all have position 0, so positions can't tell their teams apart.
		const distinct = new Set(sorted.map((m) => m.slot)).size === sorted.length
		// Whole teams side by side pair up in order wherever they start: two players added to a tee
		// time that already had three are one team, though their places are 3 and 4.
		const sideBySide =
			sorted.length % teamSize === 0 && sorted.every((m, i) => m.slot === sorted[0].slot + i)
		const byTeam = new Map<number, TeamMember[]>()
		sorted.forEach((m, i) => {
			const n = Math.floor((distinct && !sideBySide ? m.slot : i) / teamSize)
			byTeam.set(n, [...(byTeam.get(n) ?? []), m])
		})
		byTeam.forEach(setTeam)
	}

	const byPlayer = new Map(members.map((m) => [m.playerId, m]))
	for (const group of teeSheetGroups) {
		const partial = group
			.flatMap((playerId) => byPlayer.get(playerId) ?? [])
			.filter((m) => teams.get(m.slotId)!.length < teamSize)
		if (partial.length === teamSize) setTeam(partial)
	}
	return teams
}
