/**
 * Shared DTOs for Golf Genius integration logging
 */

/**
 * Allowed action names for integration logging
 */
export type IntegrationActionName =
	| "Sync Event"
	| "Export Roster"
	| "Import Teesheet"
	| "Import Scores"
	| "Import Points"
	| "Import Results"
	| "Import Low Scores"
	| "Import Champions"
	| "Close Event"

/**
 * A background job's row is "running" until it finishes as "complete" or "error".
 */
export type IntegrationRunStatus = "running" | "complete" | "error"

/**
 * DTO for integration log entries (shared between API and web app)
 */
export interface IntegrationLog {
	id: number
	actionName: IntegrationActionName
	actionDate: string
	details: string | null
	eventId: number
	isSuccessful: boolean
	/** Set for background jobs; poll `GET /golfgenius/runs/:runId` for progress. */
	runId: string | null
	status: IntegrationRunStatus
	/** The job's latest progress event while it runs (and its last one after). */
	progress: unknown
	finishedAt: string | null
}
