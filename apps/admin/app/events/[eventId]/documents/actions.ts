"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"

import type { FormState } from "@/lib/form-state"
import { apiRequest } from "@/lib/server-api"

/** Deletes one of the event's documents and returns to the list it was opened from. */
export async function deleteEventDocument(
	eventId: number,
	documentId: number,
	returnTo: string,
): Promise<FormState> {
	const result = await apiRequest(`/documents/${documentId}`, "DELETE")
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath(`/events/${eventId}/documents`)
	redirect(returnTo)
}
