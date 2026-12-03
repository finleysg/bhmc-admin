import { IntegrationActionName } from "@repo/domain/types"

/**
 * Maps IntegrationActionName to backend endpoint paths
 * All endpoints are on the golfgenius controller
 */
export const INTEGRATION_ACTION_ENDPOINTS: Record<IntegrationActionName, string> = {
	"Sync Event": "sync-event",
	"Export Roster": "export-roster",
	"Import Teesheet": "import-teesheet",
	"Import Scores": "import-scores",
	"Import Points": "import-points",
	"Import Results": "import-results",
	"Import Low Scores": "import-low-scores",
	"Import Champions": "import-champions",
	"Close Event": "close-event",
}

/**
 * Actions that run as background jobs: starting one returns a run id, and its progress is
 * polled from the integration log, so it survives a page reload.
 */
export const BACKGROUND_JOBS: Set<IntegrationActionName> = new Set([
	"Export Roster",
	"Import Teesheet",
	"Import Scores",
	"Import Points",
	"Import Results",
])

export function isBackgroundJob(actionName: IntegrationActionName): boolean {
	return BACKGROUND_JOBS.has(actionName)
}

/** Proxy path that starts a background job and returns `{ runId }`. */
export function getJobApiPath(eventId: number, actionName: IntegrationActionName): string {
	return `/api/golfgenius/events/${eventId}/jobs/${INTEGRATION_ACTION_ENDPOINTS[actionName]}`
}

/** Proxy path that returns a run's integration log row. */
export function getRunApiPath(runId: string): string {
	return `/api/golfgenius/runs/${runId}`
}

/**
 * Generates the full API proxy path for an integration action
 */
export function getActionApiPath(eventId: number, actionName: IntegrationActionName): string {
	const endpoint = INTEGRATION_ACTION_ENDPOINTS[actionName]
	return `/api/golfgenius/events/${eventId}/${endpoint}`
}
