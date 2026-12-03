/**
 * Result types for Golf Genius integration operations
 */
export interface ExportError {
	slotId?: number
	playerId?: number
	email?: string
	error: string
}

export interface ImportError {
	itemId?: string
	itemName?: string
	error: string
}

export interface ExportResult {
	eventId: number
	totalPlayers: number
	created: number
	updated: number
	/** Removed from the Golf Genius roster (no longer registered). */
	removed: number
	/** Already up to date in Golf Genius; no call made. */
	skipped: number
	errors: ExportError[]
}

export interface ImportResult {
	eventId: number
	actionName: string
	totalProcessed: number
	created: number
	updated: number
	skipped: number
	errors: ImportError[]
}

export interface ImportResultSummary {
	tournamentId: number
	tournamentName: string
	eventName: string
	resultsImported: number
	skippedBlinds?: number
	errors: string[]
}

export type OperationResult = ExportResult | ImportResult

export interface UnmatchedPlayer {
	id?: number
	name?: string
	ghin?: string | null
}

export interface MemberSyncResult {
	total_players: number
	updated_players: number
	errors: ImportError[]
	unmatched: UnmatchedPlayer[]
}

export interface TrackerConfig {
	progressWriteMs: number // Least time between progress writes to the run's log row
	resultCleanupMs: number // How long to keep results in memory (default: 10 minutes)
}

export const DEFAULT_TRACKER_CONFIG: TrackerConfig = {
	progressWriteMs: 1000,
	resultCleanupMs: 10 * 60 * 1000, // 10 minutes
}
