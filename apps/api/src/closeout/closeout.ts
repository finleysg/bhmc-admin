import { formatCurrency } from "@repo/domain/functions"
import {
	type CloseoutStep,
	type CloseoutStepKey,
	EventStatusChoices,
	EventTypeChoices,
	type IntegrationActionName,
} from "@repo/domain/types"

import { playedInGolfGenius } from "../readiness/play"

/** A completed integration run: when it finished, and what it reported (JSON). */
export interface CloseoutRun {
	at: string
	details: string | null
}

/** Everything closeout reads for one event. Datetimes are ISO strings. */
export interface CloseoutSnapshot {
	event: {
		id: number
		name: string
		eventType: string
		status: string
		startType: string | null
		startDate: string
	}
	/** The format of each synced tournament ("stroke", "points", "skins", ...). */
	tournamentFormats: (string | null)[]
	/** The last completed run of each action. */
	runs: Partial<Record<IntegrationActionName, CloseoutRun>>
	/** The latest failed run of each action, when it is newer than the last completed one. */
	failures: Partial<Record<IntegrationActionName, { at: string; message: string }>>
	/** Results still Pending: imported and not yet confirmed by Close Event. */
	pendingPayouts: number
	/**
	 * Dollars: what the skins tournaments pay out, the skins fees players paid, and the event's
	 * direct payments, which may include skins but don't say how much.
	 */
	skins: { paidOut: number; collected: number; direct: number }
	/** When the event's Results document was last posted (ISO), if it has been. */
	resultsPostedAt: string | null
	/**
	 * Whether the results PDF is made here (weeknights other than scrambles and shambles); other events' results are
	 * posted by hand, so the checklist leaves the step out.
	 */
	resultsPdf: boolean
}

/**
 * Scrambles and shambles have no individual hole-by-hole scores, so scores and low scores aren't
 * imported for them. No event field says so; the name does ("4 Man Scramble", "3 of 5 Shamble").
 */
export function isScrambleOrShamble(name: string): boolean {
	return /scramble|shamble/i.test(name)
}

/**
 * Closeout applies to an event played in Golf Genius from its first day of play on, so results can
 * be imported again whenever they change. `today` is the club's calendar date (YYYY-MM-DD).
 */
export function closeoutApplies(e: CloseoutSnapshot["event"], today: string): boolean {
	if (!playedInGolfGenius(e) || e.status === EventStatusChoices.CANCELED) return false
	return today >= e.startDate
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`

function parse(run: CloseoutRun | undefined): Record<string, unknown> {
	if (!run?.details) return {}
	try {
		const parsed: unknown = JSON.parse(run.details)
		return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {}
	} catch {
		return {}
	}
}

/**
 * The errors a completed run recorded, as "who: what". Jobs log `{ itemName, error }`; Import
 * Champions logs plain messages.
 */
function runErrors(run: CloseoutRun | undefined): string[] {
	const errors = parse(run).errors
	if (!Array.isArray(errors)) return []
	return errors.flatMap((e: unknown) => {
		if (typeof e === "string") return [e]
		if (e && typeof e === "object" && "error" in e && typeof e.error === "string") {
			const name = "itemName" in e && typeof e.itemName === "string" ? e.itemName : ""
			return [name ? `${name}: ${e.error}` : e.error]
		}
		return []
	})
}

/** "270 imported, 2 errors." from a job's summary. */
function jobSummary(run: CloseoutRun): string {
	const d = parse(run)
	const processed = typeof d.totalProcessed === "number" ? d.totalProcessed : 0
	const errors = Array.isArray(d.errors) ? d.errors.length : 0
	return `${processed} imported${errors ? `, ${plural(errors, "error")}` : ""}.`
}

const after = (a: CloseoutRun | undefined, b: CloseoutRun | undefined) =>
	a != null && b != null && a.at > b.at

/**
 * A warning when the skins payouts are more than the skins fees can explain, as when the event's
 * fee is $5 but Golf Genius builds the pot at $10. A weeknight's fees are nearly all paid online,
 * so its payouts should match to within rounding. Other events also take skins in cash that may
 * not be recorded here (up to half as much again in 2026), so only about double is flagged.
 */
export function skinsWarning(s: Pick<CloseoutSnapshot, "event" | "skins">): string | null {
	const { paidOut, collected, direct } = s.skins
	const weeknight = s.event.eventType === EventTypeChoices.WEEKNIGHT
	if (paidOut === 0 || paidOut <= collected * (weeknight ? 1.05 : 1.9)) return null
	const collectedText = collected
		? `but players paid ${formatCurrency(collected)} in skins fees (${(paidOut / collected).toFixed(1)} times as much)`
		: "but no skins fees are recorded"
	const cash = weeknight ? "" : ", unless the rest was collected in cash"
	const directText = direct
		? ` Direct payments of ${formatCurrency(direct)} are also recorded: see whether they were for skins.`
		: ""
	return `Skins pay out ${formatCurrency(paidOut)}, ${collectedText}${cash}.${directText} Check the event's skins fee here against the skins amount per player in Golf Genius before closing the event or paying anyone.`
}

/** The closeout checklist: only the imports that apply to the event, then closing it. */
export function closeoutSteps(s: CloseoutSnapshot): CloseoutStep[] {
	const scores =
		s.event.eventType === EventTypeChoices.WEEKNIGHT && !isScrambleOrShamble(s.event.name)
	const points = s.tournamentFormats.includes("points")
	const { runs } = s
	const steps: CloseoutStep[] = []
	const skins = skinsWarning(s)

	const add = (
		key: CloseoutStepKey,
		action: IntegrationActionName,
		title: string,
		todo: string,
		done: (run: CloseoutRun) => string,
		stale?: string,
	) => {
		const run = runs[action]
		steps.push({
			key,
			title,
			state: !run ? "todo" : stale ? "stale" : "done",
			doneAt: run?.at ?? null,
			detail: !run ? todo : (stale ?? done(run)),
			errors: runErrors(run),
			warnings: skins && (key === "import-results" || key === "close") ? [skins] : [],
			failed: s.failures[action] ?? null,
		})
	}

	if (scores) {
		add(
			"import-scores",
			"Import Scores",
			"Import Scores",
			"Brings each player's hole-by-hole scores from Golf Genius.",
			jobSummary,
		)
	}
	if (points) {
		add(
			"import-points",
			"Import Points",
			"Import Points",
			"Brings the season points players earned.",
			jobSummary,
		)
	}
	add(
		"import-results",
		"Import Results",
		"Import Results",
		"Brings each tournament's results and payouts.",
		jobSummary,
	)
	if (scores) {
		add(
			"import-low-scores",
			"Import Low Scores",
			"Import Low Scores",
			"Records the season's low scores on each course from the imported scores.",
			(run) => {
				const created = Object.values(parse(run)).reduce<number>(
					(sum, n) => sum + (typeof n === "number" ? n : 0),
					0,
				)
				return created ? `${plural(created, "new low score")}.` : "No new low scores."
			},
			after(runs["Import Scores"], runs["Import Low Scores"])
				? "Scores were imported again since. Import low scores again."
				: undefined,
		)
	}
	add(
		"import-champions",
		"Import Champions",
		"Import Champions",
		"Records each tournament's winners as champions.",
		(run) => {
			const d = parse(run)
			const created = typeof d.championsCreated === "number" ? d.championsCreated : 0
			const errors = Array.isArray(d.errors) ? d.errors.length : 0
			return `${plural(created, "champion")}${errors ? `, ${plural(errors, "error")}` : ""}.`
		},
		after(runs["Import Results"], runs["Import Champions"])
			? "Results were imported again since. Import champions again."
			: undefined,
	)
	if (s.resultsPdf) {
		const posted = s.resultsPostedAt
		const results = runs["Import Results"]
		const stale = posted != null && results != null && results.at > posted
		steps.push({
			key: "post-results",
			title: "Post the results",
			state: !posted ? "todo" : stale ? "stale" : "done",
			doneAt: posted,
			detail: !posted
				? "Makes the results PDF (a page per course) and posts it on the event page."
				: stale
					? "Results were imported again since. Post them again."
					: "The results PDF is on the event page.",
			errors: [],
			warnings: [],
			failed: null,
		})
	}
	add(
		"close",
		"Close Event",
		"Close Event",
		"After the challenge period, close the event to make its results final and confirm its payouts.",
		() => "Closed: results are final and payouts confirmed.",
		s.pendingPayouts > 0
			? `${plural(s.pendingPayouts, "result")} imported since it was closed. Close it again to confirm them.`
			: undefined,
	)

	return steps
}
