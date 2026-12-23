import { z } from "zod"

import type { CloseoutService, ResultsPdfService } from "../closeout"
import type { GolfGeniusJobsService } from "../golfgenius/services/golf-genius-jobs.service"
import type { ReportsService } from "../reports"

import { apply, APPLY_NOTE, id, READ, tool, ToolError, WRITE, type McpTool } from "./mcp-tool"

export interface CloseoutToolServices {
	closeout: CloseoutService
	resultsPdf: ResultsPdfService
	jobs: GolfGeniusJobsService
	reports: ReportsService
}

/** The imports an agent can run, by closeout step. */
const IMPORTS = ["scores", "points", "results", "low-scores", "champions"] as const

const season = z.number().int().min(2000).max(2100)

/**
 * Results and closeout (admin modernization slice 6): the checklist, the imports, closing the
 * event, and reads of the imported data so an agent can check it. Wrong data is fixed in Golf
 * Genius (or in our code) and imported again; there are no tools to edit it here.
 */
export function closeoutTools({
	closeout,
	resultsPdf,
	jobs,
	reports,
}: CloseoutToolServices): McpTool[] {
	return [
		tool({
			name: "get_event_closeout",
			title: "Event closeout",
			description:
				"Closeout for one event: the imports that apply to it (scores and low scores for weeknights other than scrambles and shambles, points when it has a points tournament, results and champions always), then closing it. Each step has its state (done, stale meaning import it again, or todo), when it last completed, the errors its last run recorded, any failure since, and warnings: money that looks wrong, such as skins paying out far more than the fees collected. Always tell the user about warnings. Also whether the event is closed and how many results are pending (imported, not yet confirmed by closing).",
			roles: ["event-admin"],
			annotations: READ,
			inputSchema: z.object({ eventId: id }),
			run: ({ eventId }) => closeout.forEvent(eventId),
		}),

		tool({
			name: "import_golf_genius_results",
			title: "Import results from Golf Genius",
			description:
				"Runs one closeout import for an event. scores, points, and results read Golf Genius and run as background jobs: applying returns a run id; follow it with get_golf_genius_run until its status is complete or error. low-scores (the season's new low scores on each course, from the imported scores) and champions (each tournament's winners, replacing the event's champions) run at once and return what they did. Import again whenever results change in Golf Genius; low scores need scores first, and champions need results first. A tournament whose payouts are already posted or delivered keeps its results and reports an error. After results finish, call get_event_closeout and tell the user about any warnings before doing anything else." +
				APPLY_NOTE,
			roles: ["event-admin"],
			annotations: WRITE,
			inputSchema: z.object({ eventId: id, import: z.enum(IMPORTS), apply }),
			run: async ({ eventId, import: which, apply }) => {
				if (!apply) {
					const state = await closeout.forEvent(eventId)
					const step = state.steps.find((s) => s.key === `import-${which}`)
					if (!step) {
						throw new ToolError(
							`Import ${which} doesn't apply to this event. Its closeout steps: ${state.steps.map((s) => s.key).join(", ")}.`,
						)
					}
					return { dryRun: true, wouldImport: step.title, now: step }
				}
				switch (which) {
					case "scores":
					case "points":
					case "results":
						return { runId: await jobs.start(eventId, `import-${which}`) }
					case "low-scores":
						return jobs.importLowScores(eventId)
					case "champions":
						return jobs.importChampions(eventId)
				}
			},
		}),

		tool({
			name: "close_event",
			title: "Close an event",
			description:
				"Closes an event after the challenge period: its results become final and its pending payouts are confirmed, ready to be posted or delivered. Payouts already confirmed, posted, or delivered are left alone. If results are imported again later, close it again to confirm the new ones. The dry run says how many results would be confirmed, with any warnings; don't close an event with warnings until the user has seen them." +
				APPLY_NOTE,
			roles: ["event-admin"],
			annotations: WRITE,
			inputSchema: z.object({ eventId: id, apply }),
			run: async ({ eventId, apply }, ctx) => {
				if (apply) return closeout.close(eventId, ctx.audit)
				const state = await closeout.forEvent(eventId)
				return {
					dryRun: true,
					closed: state.closed,
					wouldConfirm: state.pendingPayouts,
					warnings: state.steps.find((s) => s.key === "close")?.warnings ?? [],
				}
			},
		}),

		tool({
			name: "post_results_pdf",
			title: "Post the results PDF",
			description:
				"Makes a weeknight's results PDF (individual or team) from its imported results (a page per course: stroke results gross beside net with flights and teams apart, skins, and proxies) and posts it on the event page as its Results document, filed in the document library. Posting again adds a new version. Other events (majors, scrambles, shambles) have their results posted by hand. The dry run lists what each course's page would show, or why the event's PDF isn't made here. Import results first." +
				APPLY_NOTE,
			roles: ["event-admin"],
			annotations: WRITE,
			inputSchema: z.object({ eventId: id, apply }),
			run: async ({ eventId, apply }, ctx) => {
				if (apply) return resultsPdf.post({ user: ctx.user, audit: ctx.audit }, eventId)
				const layout = await resultsPdf.layout(eventId)
				if ("reason" in layout) throw new ToolError(layout.reason)
				const names = (pairs: { gross: { name: string } | null; net: { name: string } | null }[]) =>
					pairs.flatMap((p) => [p.gross?.name, p.net?.name].filter(Boolean))
				return {
					dryRun: true,
					title: layout.title,
					pages: layout.courses.map((c) => ({
						course: c.course,
						results: names(c.scoring),
						skins: names(c.skins),
						proxies: c.proxies.map((p) => p.name),
					})),
				}
			},
		}),

		tool({
			name: "get_event_results",
			title: "Event results",
			description:
				"An event's imported results, as on the admin's results report: a section per tournament (stroke, skins, proxies, ...) with each player's flight, position, score, and amount won. Use it to check the imports against Golf Genius.",
			roles: ["event-admin"],
			annotations: READ,
			inputSchema: z.object({ eventId: id }),
			run: async ({ eventId }) => {
				const { eventName, sections } = await reports.getEventResultsReport(eventId)
				return { eventName, sections }
			},
		}),

		tool({
			name: "get_event_points",
			title: "Event points",
			description:
				"The season points an event awarded, as on the admin's points report: each player's tournament, gross or net, position, score, and points.",
			roles: ["event-admin"],
			annotations: READ,
			inputSchema: z.object({ eventId: id }),
			run: ({ eventId }) => reports.getPointsReport(eventId),
		}),

		tool({
			name: "list_low_scores",
			title: "Season low scores",
			description:
				"A season's low scores on each course, gross and net, with the players who hold them (ties list each player).",
			roles: ["event-admin"],
			annotations: READ,
			inputSchema: z.object({ season }),
			run: ({ season }) => closeout.lowScores(season),
		}),

		tool({
			name: "list_champions",
			title: "Champions",
			description:
				"Champions (tournament winners by flight, gross or net) for a season, an event, or both. Give at least one.",
			roles: ["event-admin"],
			annotations: READ,
			inputSchema: z.object({ season: season.optional(), eventId: id.optional() }),
			run: ({ season, eventId }) => closeout.champions({ season, eventId }),
		}),
	]
}
