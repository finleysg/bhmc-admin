/**
 * What a roster sync would change in Golf Genius (`POST /golfgenius/events/:id/roster/preview`).
 * Apply it by starting the `export-roster` job with its `planId`; the apply is refused if the plan
 * has changed since.
 */
export interface RosterSyncPreview {
	eventId: number
	planId: string
	/** Registered players Golf Genius doesn't have yet. */
	add: { slotId: number; name: string }[]
	/** Players whose details differ in Golf Genius, with the fields that differ. */
	update: { memberId: string; slotId: number; name: string; changes: string[] }[]
	/** Golf Genius golfers no longer registered. Removing them also takes them off its tee sheet. */
	remove: { memberId: string; name: string }[]
	/** Players already up to date. */
	unchanged: number
}
