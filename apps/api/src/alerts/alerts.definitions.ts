import type { AlertType } from "@repo/domain/types"

/** Every alert an admin can opt in to, in the order shown. */
export const ALERT_DEFINITIONS: Record<AlertType, { label: string; description: string }> = {
	"registration-readiness": {
		label: "Ready to open registration",
		description: "An event's signup opens soon and its setup has problems.",
	},
	"play-readiness": {
		label: "Ready to play",
		description: "An event is about to be played and its roster or tee sheet isn't ready.",
	},
	"results-not-closed": {
		label: "Results not closed",
		description: "An event's results were imported, but it hasn't been closed.",
	},
	"credit-not-posted": {
		label: "Credit not posted",
		description: "An event is closed, but its pro shop credit isn't marked posted.",
	},
	"cash-not-delivered": {
		label: "Cash not delivered",
		description: "An event is closed, but its skins cash isn't marked delivered.",
	},
}

export const ALERT_TYPES = Object.keys(ALERT_DEFINITIONS) as AlertType[]
