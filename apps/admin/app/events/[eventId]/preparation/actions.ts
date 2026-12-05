"use server"

import { revalidatePath } from "next/cache"

import type { IntegrationLog, RosterSyncPreview } from "@repo/domain/types"

import type { FormState } from "@/lib/form-state"
import { apiRequest } from "@/lib/server-api"

/** The Golf Genius jobs the checklists start; their progress is read from the run. */
export type GolfGeniusJob =
	"export-roster" | "import-teesheet" | "import-scores" | "import-points" | "import-results"

type Result<T> = { ok: true; data: T } | { ok: false; message: string }

// The layout shows the readiness indicator, so refresh the whole event.
const refresh = (eventId: number) => revalidatePath(`/events/${eventId}`, "layout")

/** Links the event to Golf Genius (by date) and syncs its rounds, tournaments, and courses. */
export async function syncEvent(eventId: number): Promise<FormState> {
	const result = await apiRequest(`/golfgenius/events/${eventId}/sync-event`, "POST")
	if (!result.ok) return { status: "error", message: result.message }
	refresh(eventId)
	return { status: "success", message: "Event synced with Golf Genius" }
}

/** What Sync Roster would change in Golf Genius; nothing is written. */
export async function previewRosterSync(eventId: number): Promise<Result<RosterSyncPreview>> {
	const result = await apiRequest<RosterSyncPreview>(
		`/golfgenius/events/${eventId}/roster/preview`,
		"POST",
	)
	return result.ok ? result : { ok: false, message: result.message }
}

/** Starts a job and returns its run id (roster sync applies the previewed plan). */
export async function startJob(
	eventId: number,
	job: GolfGeniusJob,
	planId?: string,
): Promise<Result<string>> {
	const result = await apiRequest<{ runId: string }>(
		`/golfgenius/events/${eventId}/jobs/${job}`,
		"POST",
		planId ? { planId } : undefined,
	)
	return result.ok ? { ok: true, data: result.data.runId } : { ok: false, message: result.message }
}

/** A job's integration log row: its status and progress. Refreshes the page once it's done. */
export async function readRun(eventId: number, runId: string): Promise<Result<IntegrationLog>> {
	const result = await apiRequest<IntegrationLog>(`/golfgenius/runs/${runId}`)
	if (!result.ok) return { ok: false, message: result.message }
	if (result.data.status !== "running") refresh(eventId)
	return result
}
