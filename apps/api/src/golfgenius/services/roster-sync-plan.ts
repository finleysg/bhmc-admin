import { createHash } from "node:crypto"

import type { GgMember, GgRegistrationData } from "../api-data"

/** A registered player, with the registration Golf Genius should hold for them. */
export interface RosterEntry {
	slotId: number
	playerId: number
	ghin: string | null
	name: string
	/** The Golf Genius member id the slot last recorded, if any. */
	slotGgId: string | null
	payload: GgRegistrationData
}

export interface RosterAdd {
	slotId: number
	playerId: number
	name: string
	payload: GgRegistrationData
}

export interface RosterUpdate {
	memberId: string
	slotId: number
	playerId: number
	name: string
	/** The fields that differ from Golf Genius: `first_name`, `bhmc_team`, ... */
	changes: string[]
	payload: GgRegistrationData
}

export interface RosterUnchanged {
	memberId: string
	slotId: number
	slotGgId: string | null
}

export interface RosterRemove {
	memberId: string
	name: string
	externalId: string | null
}

export interface RosterPlan {
	add: RosterAdd[]
	update: RosterUpdate[]
	unchanged: RosterUnchanged[]
	remove: RosterRemove[]
}

export function normalizeGhin(ghin?: string | null): string | null {
	if (!ghin) return null
	const trimmed = String(ghin).trim().replace(/^0+/, "")
	return trimmed || null
}

/** Golf Genius returns missing custom fields as null; treat null, undefined, and "" as the same. */
function text(value: unknown): string {
	if (value === null || value === undefined) return ""
	if (typeof value === "string") return value.trim()
	if (typeof value === "number" || typeof value === "boolean") return String(value)
	return JSON.stringify(value)
}

function changedFields(payload: GgRegistrationData, member: GgMember): string[] {
	const changes: string[] = []
	if (text(payload.external_id) !== text(member.external_id)) changes.push("external_id")
	if (text(payload.first_name) !== text(member.first_name)) changes.push("first_name")
	if (text(payload.last_name) !== text(member.last_name)) changes.push("last_name")
	if (text(payload.email).toLowerCase() !== text(member.email).toLowerCase()) changes.push("email")
	if (
		normalizeGhin(payload.handicap_network_id) !==
		normalizeGhin(member.handicap.handicap_network_id)
	) {
		changes.push("handicap_network_id")
	}
	for (const [field, value] of Object.entries(payload.custom_fields)) {
		if (text(value) !== text(member.custom_fields[field])) changes.push(field)
	}
	// The roster read doesn't include round attendance, so rounds can't be compared. They only
	// change when the event's rounds change, which happens before the roster is first sent.
	return changes
}

/**
 * Decide what Golf Genius needs so its roster matches the registered players.
 *
 * Each player matches at most one Golf Genius member: by slot id (`external_id`), then by our
 * player id (`bhmc_player_id`), then by GHIN. Matching by player keeps a player who moved slots
 * on Golf Genius's tee sheet: removing and re-adding him would lose the group, course, tee, and
 * flight assigned there. A member no player matches is removed. Members Golf Genius already
 * flags deleted are ignored.
 */
export function planRosterSync(entries: RosterEntry[], roster: GgMember[]): RosterPlan {
	const live = roster.filter((m) => !m.deleted)
	const unmatched = new Set(live)

	const bySlotId = new Map<string, GgMember>()
	const byPlayerId = new Map<string, GgMember>()
	const byGhin = new Map<string, GgMember>()
	for (const member of live) {
		if (member.external_id) bySlotId.set(member.external_id.trim(), member)
		const playerId = text(member.custom_fields.bhmc_player_id)
		if (playerId) byPlayerId.set(playerId, member)
		const ghin = normalizeGhin(member.handicap.handicap_network_id)
		if (ghin) byGhin.set(ghin, member)
	}

	const take = (member: GgMember | undefined): GgMember | undefined => {
		if (!member || !unmatched.has(member)) return undefined
		unmatched.delete(member)
		return member
	}

	const plan: RosterPlan = { add: [], update: [], unchanged: [], remove: [] }

	// Slot ids first for everyone, so a player matched by GHIN can't take another slot's member.
	const matches = new Map<RosterEntry, GgMember>()
	for (const entry of entries) {
		const member = take(bySlotId.get(String(entry.slotId)))
		if (member) matches.set(entry, member)
	}
	for (const entry of entries) {
		if (matches.has(entry)) continue
		const ghin = normalizeGhin(entry.ghin)
		const member =
			take(byPlayerId.get(String(entry.playerId))) ?? (ghin ? take(byGhin.get(ghin)) : undefined)
		if (member) matches.set(entry, member)
	}

	for (const entry of entries) {
		const member = matches.get(entry)
		if (!member) {
			plan.add.push({
				slotId: entry.slotId,
				playerId: entry.playerId,
				name: entry.name,
				payload: entry.payload,
			})
			continue
		}
		const changes = changedFields(entry.payload, member)
		if (changes.length > 0) {
			plan.update.push({
				memberId: member.id,
				slotId: entry.slotId,
				playerId: entry.playerId,
				name: entry.name,
				changes,
				payload: entry.payload,
			})
		} else {
			plan.unchanged.push({ memberId: member.id, slotId: entry.slotId, slotGgId: entry.slotGgId })
		}
	}

	for (const member of unmatched) {
		plan.remove.push({ memberId: member.id, name: member.name, externalId: member.external_id })
	}

	plan.add.sort((a, b) => a.slotId - b.slotId)
	plan.update.sort((a, b) => a.slotId - b.slotId)
	plan.remove.sort((a, b) => a.name.localeCompare(b.name))
	return plan
}

/**
 * Identifies the Golf Genius writes a plan makes, so an apply can refuse to run a plan that
 * differs from the one the admin previewed.
 */
export function rosterPlanId(plan: RosterPlan): string {
	const writes = {
		add: plan.add.map((a) => a.slotId),
		update: plan.update.map((u) => [u.memberId, u.slotId, u.changes]),
		remove: plan.remove.map((r) => r.memberId).sort(),
	}
	return createHash("sha256").update(JSON.stringify(writes)).digest("hex").slice(0, 16)
}
