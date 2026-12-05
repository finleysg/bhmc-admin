import { registrationOpensAt } from "@repo/domain/functions"
import {
	EventStatusChoices,
	EventTypeChoices,
	type PreparationStep,
	StartTypeChoices,
} from "@repo/domain/types"

import type { Finding } from "./checks"

/** A finished integration run: when, and what it reported. */
export interface PlayRun {
	at: string
	details: string | null
}

/** Registration changes since a point in time, by kind. */
export interface ChangeCounts {
	drops: number
	/** Players added or moved in by an admin, swaps, replacements. */
	moves: number
	/** Fees added after signing up (skins, carts), and new confirmed sign-ups. */
	fees: number
}

/** How Golf Genius's live tee sheet differs from the imported pairings (names). */
export interface TeesheetDiff {
	moved: string[]
	added: string[]
	removed: string[]
}

/** Everything the Ready to Play checks read for one event. Datetimes are ISO strings. */
export interface PlaySnapshot {
	event: {
		id: number
		eventType: string
		status: string
		startType: string | null
		startDate: string
		rounds: number | null
		prioritySignupStart: string | null
		signupStart: string | null
	}
	ggId: string | null
	/** Synced rounds and how many tournaments each has. */
	rounds: { roundNumber: number; tournaments: number }[]
	lastSyncEvent: PlayRun | null
	lastRosterSync: PlayRun | null
	lastTeesheetImport: PlayRun | null
	registeredPlayers: number
	changesSinceRosterSync: ChangeCounts
	changesSinceTeesheetImport: ChangeCounts
	pairings: { players: number; missingTeeTime: number }
	documents: { teeSheetAt: string | null; flights: number }
	/** Only when the live tee sheet was read (the event's Preparation page). */
	liveTeesheet?: TeesheetDiff
}

/** One player's place on a tee sheet: their group (Golf Genius's GGID) and tee time, per round. */
export interface TeesheetPlace {
	roundNumber: number
	playerId: number
	name: string
	groupGgid: string
	teeTime: string
}

/** Who moved group or time, joined, or left Golf Genius's tee sheet since it was imported. */
export function diffTeesheet(imported: TeesheetPlace[], live: TeesheetPlace[]): TeesheetDiff {
	const key = (p: TeesheetPlace) => `${p.roundNumber}:${p.playerId}`
	const before = new Map(imported.map((p) => [key(p), p]))
	const now = new Map(live.map((p) => [key(p), p]))
	const names = (places: TeesheetPlace[]) => [...new Set(places.map((p) => p.name))].sort()

	return {
		// Our names where we have them; Golf Genius writes "Last, First".
		moved: names(
			imported.filter((was) => {
				const p = now.get(key(was))
				return p && (was.groupGgid !== p.groupGgid || was.teeTime.trim() !== p.teeTime.trim())
			}),
		),
		added: names(live.filter((p) => !before.has(key(p)))),
		removed: names(imported.filter((p) => !now.has(key(p)))),
	}
}

const total = (c: ChangeCounts) => c.drops + c.moves + c.fees

function describe(c: ChangeCounts): string {
	const parts = [
		c.drops && `${c.drops} drop${c.drops === 1 ? "" : "s"}`,
		c.moves && `${c.moves} move${c.moves === 1 ? "" : "s"} or add${c.moves === 1 ? "" : "s"}`,
		c.fees && `${c.fees} fee change${c.fees === 1 ? "" : "s"} (such as skins)`,
	].filter(Boolean)
	return parts.join(", ")
}

/** The last day of play, as YYYY-MM-DD (multi-round events play on consecutive days). */
function lastDay(e: PlaySnapshot["event"]): string {
	const days = Math.max(1, e.rounds ?? 1) - 1
	const d = new Date(`${e.startDate}T12:00:00Z`)
	d.setUTCDate(d.getUTCDate() + days)
	return d.toISOString().slice(0, 10)
}

/** Events played in Golf Genius: weeknights, majors, and opens with a tee-time or shotgun start. */
export function playedInGolfGenius(
	e: Pick<PlaySnapshot["event"], "eventType" | "startType">,
): boolean {
	const types: string[] = [
		EventTypeChoices.WEEKNIGHT,
		EventTypeChoices.WEEKEND_MAJOR,
		EventTypeChoices.OPEN,
	]
	const starts: (string | null)[] = [StartTypeChoices.TEETIMES, StartTypeChoices.SHOTGUN]
	return types.includes(e.eventType) && starts.includes(e.startType)
}

/**
 * Ready to Play applies to an event played in Golf Genius, from when registration opens until its
 * last day of play has passed. `today` is the club's calendar date (YYYY-MM-DD).
 */
export function playApplies(e: PlaySnapshot["event"], now: Date, today: string): boolean {
	if (!playedInGolfGenius(e) || e.status === EventStatusChoices.CANCELED) return false
	const opens = registrationOpensAt(e)
	if (opens == null || Date.parse(opens) > now.getTime()) return false
	return today <= lastDay(e)
}

/** The errors a finished run recorded: writes or players it couldn't do, as "who: what". */
function runErrors(run: PlayRun | null): string[] {
	if (!run?.details) return []
	try {
		const parsed = JSON.parse(run.details) as { errors?: { itemName?: string; error?: string }[] }
		return (parsed.errors ?? [])
			.filter((e) => e.error)
			.map((e) => (e.itemName ? `${e.itemName}: ${e.error}` : e.error!))
	} catch {
		return []
	}
}

const isMissingTeeTime = (error: string) => error.includes("no tee time")

/** The first few errors, for a finding. */
function listed(errors: string[]): string {
	const shown = errors.slice(0, 3).join("; ")
	return errors.length > 3 ? `${shown}; and ${errors.length - 3} more` : shown
}

/** The preparation checklist, in the order the steps are done. */
export function preparationSteps(s: PlaySnapshot): PreparationStep[] {
	const linked = Boolean(s.ggId) && s.rounds.length > 0
	const rosterChanges = total(s.changesSinceRosterSync)
	const rosterFailures = runErrors(s.lastRosterSync).length
	const skippedPlayers = runErrors(s.lastTeesheetImport).filter((e) => !isMissingTeeTime(e)).length
	const importStale =
		s.lastTeesheetImport != null &&
		(total(s.changesSinceTeesheetImport) > 0 ||
			skippedPlayers > 0 ||
			(s.lastRosterSync != null && s.lastRosterSync.at > s.lastTeesheetImport.at) ||
			(s.liveTeesheet != null &&
				s.liveTeesheet.moved.length + s.liveTeesheet.added.length + s.liveTeesheet.removed.length >
					0))
	const imported = s.lastTeesheetImport != null && s.pairings.players > 0

	return [
		{
			key: "link",
			title: "Create in Golf Genius and link it",
			kind: "manual",
			state: linked ? "done" : "todo",
			doneAt: linked ? (s.lastSyncEvent?.at ?? null) : null,
			detail: linked
				? `Linked, ${s.rounds.length} round${s.rounds.length === 1 ? "" : "s"}.`
				: "Clone the event from its Golf Genius template, then run Sync Event to link it.",
		},
		{
			key: "sync-roster",
			title: "Sync Roster",
			kind: "system",
			state: !s.lastRosterSync
				? "todo"
				: rosterChanges > 0 || rosterFailures > 0
					? "stale"
					: "done",
			doneAt: s.lastRosterSync?.at ?? null,
			detail: !s.lastRosterSync
				? `Send the ${s.registeredPlayers} registered players to Golf Genius.`
				: rosterFailures > 0
					? `${rosterFailures} Golf Genius write${rosterFailures === 1 ? "" : "s"} failed in the last sync.`
					: rosterChanges > 0
						? `Since the last sync: ${describe(s.changesSinceRosterSync)}.`
						: `${s.registeredPlayers} players, no changes since.`,
		},
		{
			key: "golf-genius-setup",
			title: "Finish setup in Golf Genius",
			kind: "manual",
			state: imported ? "done" : "todo",
			doneAt: null,
			detail: imported
				? "Pairings, courses, tees, and flights are set (the tee sheet was imported)."
				: "In Golf Genius: pair the groups and set each group's course and tees, and the flights. Then import the tee sheet.",
		},
		{
			key: "import-teesheet",
			title: "Import Tee Sheet",
			kind: "system",
			state: !imported ? "todo" : importStale ? "stale" : "done",
			doneAt: s.lastTeesheetImport?.at ?? null,
			detail: !imported
				? "Brings Golf Genius's groups here, so players get a link to their group's scoring."
				: skippedPlayers > 0
					? `${skippedPlayers} player${skippedPlayers === 1 ? " wasn't" : "s weren't"} placed in a group.`
					: importStale
						? "The tee sheet changed since it was imported. Optional: import again to update scoring links."
						: `${s.pairings.players} players in groups.`,
		},
		{
			key: "documents",
			title: "Post the tee sheet and flights",
			// Downloaded from Golf Genius, but posted here.
			kind: "system",
			state: !s.documents.teeSheetAt ? "todo" : "done",
			doneAt: s.documents.teeSheetAt,
			detail: s.documents.teeSheetAt
				? `Tee sheet posted${s.documents.flights ? `, ${s.documents.flights} flights report${s.documents.flights === 1 ? "" : "s"}` : ", no flights reports"}.`
				: "Download Golf Genius's tee sheet and flights reports, and upload them here.",
		},
	]
}

/** Ready to Play findings. Warnings can be dismissed; late changes are normal. */
export function playFindings(s: PlaySnapshot): Finding[] {
	const findings: Finding[] = []
	const add = (f: Omit<Finding, "subject" | "tab"> & { subject?: string }) =>
		findings.push({ subject: "", tab: "preparation", ...f })

	if (!s.ggId || s.rounds.length === 0) {
		add({
			code: "play-not-linked",
			severity: "blocking",
			what: "The event isn't linked to Golf Genius.",
			why: "Nothing can be sent to Golf Genius, and results can't be imported, until it is.",
			fix: "Clone the event from its Golf Genius template, then run Sync Event.",
		})
		return findings
	}

	for (const r of s.rounds.filter((r) => r.tournaments === 0)) {
		add({
			code: "play-round-without-tournaments",
			subject: String(r.roundNumber),
			severity: "warning",
			what: `Round ${r.roundNumber} has no tournaments.`,
			why: "Results and points are imported from the round's tournaments.",
			fix: "Set up the round's tournaments in Golf Genius, then run Sync Event again.",
		})
	}

	if (!s.lastRosterSync) {
		add({
			code: "play-roster-not-synced",
			severity: "blocking",
			what: "The roster hasn't been sent to Golf Genius.",
			why: "Golf Genius can't pair players it doesn't have.",
			fix: "Run Sync Roster.",
		})
	} else {
		// A run completes even when some writes fail; it records them as errors.
		const failed = runErrors(s.lastRosterSync)
		if (failed.length > 0) {
			add({
				code: "play-roster-sync-failed",
				severity: "blocking",
				what: `${failed.length} Golf Genius write${failed.length === 1 ? "" : "s"} failed in the last roster sync: ${listed(failed)}.`,
				why: "Golf Genius's roster doesn't match registrations: players may be missing, or dropped players still there.",
				fix: "Run Sync Roster again; it sends only what is still out of step.",
			})
		}
	}
	if (s.lastRosterSync && total(s.changesSinceRosterSync) > 0) {
		add({
			code: "play-roster-changed",
			severity: "warning",
			what: `Registrations changed since the last roster sync: ${describe(s.changesSinceRosterSync)}.`,
			why: "Golf Genius still has the old roster: dropped players, and skins that aren't recorded.",
			fix: "Run Sync Roster again before play.",
		})
	}

	if (!s.lastTeesheetImport || s.pairings.players === 0) {
		add({
			code: "play-teesheet-not-imported",
			severity: "blocking",
			what: "The tee sheet hasn't been imported from Golf Genius.",
			why: "Players get their scoring link from the imported groups.",
			fix: "Finish the pairings in Golf Genius, then run Import Tee Sheet.",
		})
	} else {
		const importErrors = runErrors(s.lastTeesheetImport)
		for (const error of importErrors.filter(isMissingTeeTime)) {
			add({
				code: "play-teesheet-missing-times",
				severity: "blocking",
				what: error,
				why: "Players in those groups don't know when they tee off.",
				fix: "Assign the groups' tee times in Golf Genius, then run Import Tee Sheet again.",
			})
		}
		// The import completes even when it can't place some players; it records them as errors.
		const skipped = importErrors.filter((e) => !isMissingTeeTime(e))
		if (skipped.length > 0) {
			add({
				code: "play-teesheet-players-skipped",
				severity: "warning",
				what: `${skipped.length} player${skipped.length === 1 ? " wasn't" : "s weren't"} placed in a group by the tee sheet import: ${listed(skipped)}.`,
				why: "Those players get no scoring link. A golfer added by hand in Golf Genius (a guest) has no player here.",
				fix: "Fix the course, tee, or player in Golf Genius and import again, or dismiss this if they are guests.",
			})
		}
		const sinceImport = total(s.changesSinceTeesheetImport)
		if (sinceImport > 0) {
			add({
				code: "play-teesheet-registrations-changed",
				severity: "warning",
				what: `Registrations changed since the tee sheet was imported: ${describe(s.changesSinceTeesheetImport)}.`,
				why: "If groups changed in Golf Genius, scoring links here point to the old groups.",
				fix: "Import Tee Sheet again, or dismiss this if the groups didn't change.",
			})
		}
		const live = s.liveTeesheet
		if (live && live.moved.length + live.added.length + live.removed.length > 0) {
			const parts = [
				live.moved.length && `moved: ${live.moved.join(", ")}`,
				live.added.length && `added: ${live.added.join(", ")}`,
				live.removed.length && `removed: ${live.removed.join(", ")}`,
			].filter(Boolean)
			add({
				code: "play-teesheet-differs",
				severity: "warning",
				what: `Golf Genius's tee sheet differs from the imported one (${parts.join("; ")}).`,
				why: "Those players' scoring links point to their old groups.",
				fix: "Import Tee Sheet again, or dismiss this to leave the links as they are.",
			})
		}
	}

	if (!s.documents.teeSheetAt) {
		add({
			code: "play-teesheet-document-missing",
			severity: "blocking",
			what: "The tee sheet isn't posted.",
			why: "Players look for their tee time in the event's documents.",
			fix: "Download the tee sheet from Golf Genius and upload it here.",
		})
	} else if (s.lastTeesheetImport && s.lastTeesheetImport.at > s.documents.teeSheetAt) {
		add({
			code: "play-teesheet-document-stale",
			severity: "warning",
			what: "The tee sheet was imported again after the posted tee sheet was uploaded.",
			why: "The posted tee sheet may not show the latest groups.",
			fix: "Upload a fresh tee sheet from Golf Genius, or dismiss this if the groups didn't change.",
		})
	}
	if (s.documents.flights === 0) {
		add({
			code: "play-flights-document-missing",
			severity: "warning",
			what: "No flights report is posted.",
			why: "Players check their flight before play.",
			fix: "Upload the flights reports from Golf Genius, or dismiss this if the event has no flights.",
		})
	}

	return findings
}
