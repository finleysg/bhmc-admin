"use server"

import { revalidatePath } from "next/cache"

import type { FormState } from "@/lib/form-state"
import { apiRequest } from "@/lib/server-api"

/** The closeout steps that run in one request (the imports with progress are jobs). */
export type CloseoutAction = "import-low-scores" | "import-champions" | "post-results" | "close"

const DONE: Record<CloseoutAction, string> = {
	"import-low-scores": "Low scores imported",
	"import-champions": "Champions imported",
	"post-results": "Results posted on the event page",
	close: "Event closed: results are final and payouts confirmed",
}

const PATHS: Record<CloseoutAction, (eventId: number) => string> = {
	"import-low-scores": (id) => `/golfgenius/events/${id}/import-low-scores`,
	"import-champions": (id) => `/golfgenius/events/${id}/import-champions`,
	"post-results": (id) => `/events/${id}/results-pdf`,
	close: (id) => `/events/${id}/close`,
}

export async function runCloseoutAction(
	eventId: number,
	action: CloseoutAction,
): Promise<FormState> {
	const result = await apiRequest(PATHS[action](eventId), "POST")
	if (!result.ok) return { status: "error", message: result.message }
	revalidatePath(`/events/${eventId}/closeout`)
	return { status: "success", message: DONE[action] }
}
