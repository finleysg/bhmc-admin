"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import type { FormState } from "@/lib/form-state"
import { invalidForm } from "@/lib/form-validation"
import { apiRequest } from "@/lib/server-api"

const codeSchema = z.object({
	displayName: z.string().trim().min(1, "Enter a name").max(100, "Use at most 100 characters"),
	location: z.string().trim().min(1, "Enter a location").max(50, "Use at most 50 characters"),
})

export type ClubDocumentCodeField = keyof z.input<typeof codeSchema>

/** Renames a club document code or changes where it appears. The code itself is fixed. */
export async function updateClubDocumentCode(
	code: string,
	_prev: FormState,
	formData: FormData,
): Promise<FormState> {
	const parsed = codeSchema.safeParse({
		displayName: formData.get("displayName") ?? "",
		location: formData.get("location") ?? "",
	})
	if (!parsed.success) return invalidForm<ClubDocumentCodeField>(parsed.error)

	const result = await apiRequest(
		`/club-document-codes/${encodeURIComponent(code)}`,
		"PATCH",
		parsed.data,
	)
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/club/documents", "layout")
	return { status: "success", message: "Club document saved" }
}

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
