/** A step of an event's closeout, in the order it is done. */
export type CloseoutStepKey =
	| "import-scores"
	| "import-points"
	| "import-results"
	| "import-low-scores"
	| "import-champions"
	| "post-results"
	| "close"

/** Done; done but out of date (rerun it); or not done yet. */
export type CloseoutStepState = "done" | "stale" | "todo"

export interface CloseoutStep {
	key: CloseoutStepKey
	title: string
	state: CloseoutStepState
	/** When it last completed (ISO), if it has. */
	doneAt: string | null
	/** What the state means right now, e.g. "Imported 212 results; 3 errors". */
	detail: string
	/** The errors the last completed run recorded (tournaments or players it couldn't import). */
	errors: string[]
	/** Something is probably wrong with the event's money: stop and check before going on. */
	warnings: string[]
	/** When the latest run failed after the last one that completed (ISO), and why. */
	failed: { at: string; message: string } | null
}

/** An event's closeout: the imports that apply to it, and closing it. */
export interface EventCloseout {
	eventId: number
	/** From the first day of play, for events played in Golf Genius. */
	applies: boolean
	/** True once Close Event has run and no results are waiting for it since. */
	closed: boolean
	/** Results imported and not yet confirmed: what closing the event would confirm. */
	pendingPayouts: number
	steps: CloseoutStep[]
}

/** A season low score on one course, gross or net, with the player who holds it. */
export interface LowScoreView {
	id: number
	season: number
	courseName: string
	isNet: boolean
	score: number
	playerId: number
	playerName: string
}

/** A champion: a tournament (or event) winner, by flight. */
export interface ChampionView {
	id: number
	season: number
	eventId: number | null
	eventName: string
	flight: string
	isNet: boolean
	score: number
	playerId: number
	playerName: string
	teamId: string | null
}
