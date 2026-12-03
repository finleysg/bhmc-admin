/** A readiness milestone: Ready to Open Registration, then Ready to Play (pre-event preparation). */
export type ReadinessMilestone = "open-registration" | "play"

export type FindingSeverity = "blocking" | "warning"

/** Red: a blocking finding. Yellow: warnings not dismissed. Green: neither. */
export type ReadinessLevel = "red" | "yellow" | "green"

/** The workspace tab where a finding is fixed. */
export type ReadinessTab =
	"event" | "registration" | "dates" | "courses" | "slots" | "fees" | "sessions" | "preparation"

/** One readiness problem: what is wrong, why it matters, and how to fix it. */
export interface ReadinessFinding {
	code: string
	/** What the finding is about within the event (e.g. a fee type id); "" when there is one per event. */
	subject: string
	severity: FindingSeverity
	what: string
	why: string
	fix: string
	tab?: ReadinessTab
	/** Warnings only: whether an Event Admin has accepted it for this event. */
	dismissed: boolean
}

export interface EventReadiness {
	eventId: number
	milestone: ReadinessMilestone
	/** False once registration has opened, or for an event without registration. */
	applies: boolean
	level: ReadinessLevel
	findings: ReadinessFinding[]
}

/** One event's readiness without its findings, for the events list. */
export interface ReadinessSummary {
	eventId: number
	applies: boolean
	level: ReadinessLevel
	blocking: number
	/** Warnings not dismissed. */
	warnings: number
}

/** A step of an event's pre-event preparation, in the order it is done. */
export type PreparationStepKey =
	"link" | "sync-roster" | "golf-genius-setup" | "import-teesheet" | "documents"

/** Done; done but out of date (rerun it); or not done yet. */
export type PreparationStepState = "done" | "stale" | "todo"

export interface PreparationStep {
	key: PreparationStepKey
	title: string
	/** Manual steps happen in Golf Genius; system steps run here. */
	kind: "manual" | "system"
	state: PreparationStepState
	/** When it was last done (ISO), if it has been. */
	doneAt: string | null
	/** What the state means right now, e.g. "8 players, 2 changes since". */
	detail: string
}

/** An event's pre-event preparation: its checklist and its Ready to Play findings. */
export interface EventPreparation {
	eventId: number
	/** From registration opening until the event's day has passed, for events played in Golf Genius. */
	applies: boolean
	steps: PreparationStep[]
	readiness: EventReadiness
}
