import { writeFile } from "node:fs/promises"

import type {
	ChampionView,
	EventCloseout,
	EventResultsReport,
	LowScoreView,
	PointsReportRow,
	PublishedDocument,
} from "@repo/domain/types"

import type { CommandContext } from "./commands"
import { CliError } from "./errors"
import { eventIdOf, startJob } from "./preparation"

/** The closeout imports, by name. scores, points, and results are background jobs. */
export const IMPORTS = ["scores", "points", "results", "low-scores", "champions"] as const
type Import = (typeof IMPORTS)[number]

function seasonOf(value: string): number {
	const n = Number(value)
	if (!Number.isInteger(n) || n < 2000 || n > 2100) throw new CliError(`Not a season: ${value}`)
	return n
}

/** Results and closeout: the imports that apply to the event, then closing it. */
export function closeoutStatus(ctx: CommandContext, eventId: string) {
	return ctx.api.get<EventCloseout>(`/events/${eventIdOf(eventId)}/closeout`)
}

/**
 * Runs one closeout import. The dry run shows the step's state, and refuses an import that
 * doesn't apply to the event.
 */
export async function ggImport(
	ctx: CommandContext,
	eventId: string,
	which: string,
	options: { apply?: boolean; wait?: boolean },
) {
	const id = eventIdOf(eventId)
	if (!(IMPORTS as readonly string[]).includes(which)) {
		throw new CliError(`Import one of: ${IMPORTS.join(", ")}`)
	}
	const name = which as Import
	if (!options.apply) {
		const state = await ctx.api.get<EventCloseout>(`/events/${id}/closeout`)
		const step = state.steps.find((s) => s.key === `import-${name}`)
		if (!step) {
			throw new CliError(
				`Import ${name} doesn't apply to this event. Its closeout steps: ${state.steps.map((s) => s.key).join(", ")}`,
			)
		}
		return { dryRun: true, wouldImport: step.title, now: step }
	}
	if (name === "low-scores" || name === "champions") {
		return ctx.api.request("POST", `/golfgenius/events/${id}/import-${name}`)
	}
	const run = await startJob(ctx, id, `import-${name}`, undefined, options.wait)
	if (name !== "results" || !options.wait) return run
	return { ...run, warnings: closeWarnings(await closeoutStatus(ctx, eventId)) }
}

/** Money that looks wrong, to check before closing the event. */
const closeWarnings = (state: EventCloseout) =>
	state.steps.find((s) => s.key === "close")?.warnings ?? []

/** Closes the event: results final, pending payouts confirmed. The dry run says how many. */
export async function closeEvent(
	ctx: CommandContext,
	eventId: string,
	options: { apply?: boolean },
) {
	const id = eventIdOf(eventId)
	if (options.apply) return ctx.api.request<EventCloseout>("POST", `/events/${id}/close`)
	const state = await ctx.api.get<EventCloseout>(`/events/${id}/closeout`)
	return {
		dryRun: true,
		closed: state.closed,
		wouldConfirm: state.pendingPayouts,
		warnings: closeWarnings(state),
	}
}

/** The event's imported results, a section per tournament, as on the admin's results report. */
export async function eventResults(ctx: CommandContext, eventId: string) {
	const report = await ctx.api.get<EventResultsReport>(
		`/reports/events/${eventIdOf(eventId)}/event-results`,
	)
	return { eventName: report.eventName, sections: report.sections }
}

/** The points the event awarded, as on the admin's points report. */
export function eventPoints(ctx: CommandContext, eventId: string) {
	return ctx.api.get<PointsReportRow[]>(`/reports/events/${eventIdOf(eventId)}/points`)
}

/** A season's low scores on each course, gross and net. */
export function lowScores(ctx: CommandContext, season: string) {
	return ctx.api.get<LowScoreView[]>(`/seasons/${seasonOf(season)}/low-scores`)
}

/** Champions for a season, an event, or both. */
export function champions(ctx: CommandContext, options: { season?: string; event?: string }) {
	if (!options.season && !options.event) throw new CliError("Give --season or --event")
	const query = new URLSearchParams()
	if (options.season) query.set("season", String(seasonOf(options.season)))
	if (options.event) query.set("eventId", String(eventIdOf(options.event)))
	return ctx.api.get<ChampionView[]>(`/champions?${query.toString()}`)
}

/**
 * The results PDF (a page per course, for weeknights). The dry run makes it, and with
 * --out saves it to look at; --apply posts it on the event page as its Results document.
 */
export async function resultsPdf(
	ctx: CommandContext,
	eventId: string,
	options: { out?: string; apply?: boolean },
) {
	const id = eventIdOf(eventId)
	if (options.apply) {
		return ctx.api.request<PublishedDocument>("POST", `/events/${id}/results-pdf`)
	}
	const pdf = await ctx.api.download(`/events/${id}/results-pdf`)
	if (options.out) await writeFile(options.out, pdf)
	return {
		dryRun: true,
		wouldPost: "The results PDF, on the event page as its Results document",
		bytes: pdf.length,
		...(options.out ? { savedTo: options.out } : {}),
	}
}
