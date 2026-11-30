"use server"

import { revalidatePath } from "next/cache"

import type { FormState } from "@/lib/form-state"
import { apiRequest } from "@/lib/server-api"

/**
 * Points a club document code at a document just uploaded: fills an empty code, or
 * replaces the document of a filled one (`staticDocumentId`).
 */
export async function setClubDocument(
	code: string,
	documentId: number,
	staticDocumentId: number | null,
): Promise<FormState> {
	const result =
		staticDocumentId === null
			? await apiRequest("/static-documents", "POST", { code, documentId })
			: await apiRequest(`/static-documents/${staticDocumentId}`, "PUT", { documentId })
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/club/documents", "layout")
	return { status: "success", message: "Club document saved" }
}

/** Empties a club document code. The document itself is kept. */
export async function removeClubDocument(staticDocumentId: number): Promise<FormState> {
	const result = await apiRequest(`/static-documents/${staticDocumentId}`, "DELETE")
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/club/documents", "layout")
	return { status: "success", message: "Club document removed" }
}
