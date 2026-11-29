"use server"

import { revalidatePath } from "next/cache"

import type { FormState } from "@/lib/form-state"
import { apiRequest } from "@/lib/server-api"

/** Deletes one of the event's documents. */
export async function deleteEventDocument(eventId: number, documentId: number): Promise<FormState> {
	const result = await apiRequest(`/documents/${documentId}`, "DELETE")
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath(`/events/${eventId}/documents`)
	return { status: "success", message: "Document deleted" }
}
