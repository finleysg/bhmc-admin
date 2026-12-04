import { z } from "zod"

import type { GolfGeniusJobsService } from "../golfgenius/services/golf-genius-jobs.service"
import type { RosterExportService } from "../golfgenius/services/roster-export.service"
import type { PreparationService } from "../readiness"

import { apply, APPLY_NOTE, id, READ, tool, ToolError, WRITE, type McpTool } from "./mcp-tool"

export interface GolfGeniusToolServices {
	preparation: PreparationService
	jobs: GolfGeniusJobsService
	rosterExport: RosterExportService
}

/** A finished run's JSON details, parsed for the agent. */
function parsed(details: string | null): unknown {
	if (!details) return null
	try {
		return JSON.parse(details) as unknown
	} catch {
		return details
	}
}

const FOLLOW = "Follow it with get_golf_genius_run until its status is complete or error."

/**
 * Pre-event preparation (admin modernization slice 5): the checklist, Ready to Play, and the
 * Golf Genius steps that run here. Jobs run in the background; a tool starts one and returns its
 * run id. Posting the tee sheet and flights PDFs is left to the admin site and the CLI.
 */
export function golfGeniusTools({
	preparation,
	jobs,
	rosterExport,
}: GolfGeniusToolServices): McpTool[] {
	return [
		tool({
			name: "get_event_preparation",
			title: "Event preparation",
			description:
				"Pre-event preparation for one event: each checklist step (link in Golf Genius, Sync Roster, finish setup in Golf Genius, Import Tee Sheet, post the tee sheet and flights) with its state, and the Ready to Play findings (blocking or warning) with what is wrong, why it matters, and how to fix it. live: true also compares Golf Genius's current tee sheet with the imported one, naming players who moved, joined, or left.",
			roles: ["event-admin"],
			annotations: READ,
			inputSchema: z.object({
				eventId: id,
				live: z.boolean().default(false).describe("Also read Golf Genius's tee sheet (slower)"),
			}),
			run: ({ eventId, live }) => preparation.forEvent(eventId, { live }),
		}),

		tool({
			name: "sync_golf_genius_event",
			title: "Sync an event with Golf Genius",
			description:
				"Links the event to its Golf Genius event (found by date in the club's category) and syncs its rounds, tournaments, and courses. Run it after cloning the event in Golf Genius, and again after changing its tournaments." +
				APPLY_NOTE,
			roles: ["event-admin"],
			annotations: WRITE,
			inputSchema: z.object({ eventId: id, apply }),
			run: async ({ eventId, apply }) => {
				if (apply) return jobs.syncEvent(eventId)
				const link = (await preparation.forEvent(eventId)).steps.find((s) => s.key === "link")
				return {
					dryRun: true,
					wouldSync:
						"Find the Golf Genius event on this event's date, link it, and sync its rounds, tournaments, and courses.",
					now: link?.detail,
				}
			},
		}),

		tool({
			name: "sync_golf_genius_roster",
			title: "Sync the roster to Golf Genius",
			description:
				"Sends the event's registered players to Golf Genius: adds new players, updates changed details (such as skins), and removes players who are no longer registered (which also takes them off Golf Genius's tee sheet). The dry run returns the plan: who would be added, updated (and which fields), and removed, with a planId. To apply, call again with apply: true and that planId; if registrations or Golf Genius changed since, it's refused and you preview again. Applying starts a background job and returns its run id. " +
				FOLLOW,
			roles: ["event-admin"],
			annotations: WRITE,
			inputSchema: z.object({
				eventId: id,
				planId: z.string().optional().describe("The planId from the dry run; required with apply"),
				apply,
			}),
			run: async ({ eventId, planId, apply }) => {
				if (!apply) return { dryRun: true, ...(await rosterExport.previewRosterSync(eventId)) }
				if (!planId)
					throw new ToolError("Preview first (without apply), then apply with its planId")
				return { runId: await jobs.start(eventId, "export-roster", { planId }) }
			},
		}),

		tool({
			name: "import_golf_genius_tee_sheet",
			title: "Import the tee sheet from Golf Genius",
			description:
				"Brings Golf Genius's groups (tee times, courses, tees) here, so each player's scoring link points to their group. Run it after the pairings are finished in Golf Genius. It replaces the event's imported groups. Applying starts a background job and returns its run id. " +
				FOLLOW +
				APPLY_NOTE,
			roles: ["event-admin"],
			annotations: WRITE,
			inputSchema: z.object({ eventId: id, apply }),
			run: async ({ eventId, apply }) => {
				if (apply) return { runId: await jobs.start(eventId, "import-teesheet") }
				const step = (await preparation.forEvent(eventId)).steps.find(
					(s) => s.key === "import-teesheet",
				)
				return {
					dryRun: true,
					wouldImport: "Replace the event's imported groups with Golf Genius's current tee sheet.",
					now: step?.detail,
					lastImported: step?.doneAt ?? null,
				}
			},
		}),

		tool({
			name: "get_golf_genius_run",
			title: "Golf Genius job status",
			description:
				"A background Golf Genius job (roster sync or an import) by run id: its status (running, complete, error), its latest progress, and once finished what it did (created, updated, removed, errors).",
			roles: ["event-admin"],
			annotations: READ,
			inputSchema: z.object({ runId: z.string().uuid() }),
			run: async ({ runId }) => {
				const run = await jobs.run(runId)
				return {
					runId: run.runId,
					action: run.actionName,
					status: run.status,
					progress: run.progress,
					startedAt: run.actionDate,
					finishedAt: run.finishedAt,
					result: parsed(run.details),
				}
			},
		}),
	]
}
