"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { z } from "zod"

import type { FormState } from "@/lib/form-state"
import { formNumber, invalidForm } from "@/lib/form-validation"
import { apiRequest } from "@/lib/server-api"

const photoSchema = z.object({
	caption: z.string().trim().min(1, "Enter a caption").max(240, "Use at most 240 characters"),
	year: formNumber("Enter a season").pipe(
		z.number().int("Enter a season").min(1900, "Enter a season").max(2100, "Enter a season"),
	),
	tags: z.array(z.string().trim().min(1).max(40)).min(1, "Choose at least one tag"),
})

export type PhotoField = keyof z.input<typeof photoSchema>

/** Saves a photo's caption, season, and tags. */
export async function updatePhoto(
	photoId: number,
	_prev: FormState,
	formData: FormData,
): Promise<FormState> {
	const parsed = photoSchema.safeParse({
		caption: formData.get("caption") ?? "",
		year: formData.get("year") ?? "",
		tags: formData.getAll("tags"),
	})
	if (!parsed.success) return invalidForm<PhotoField>(parsed.error)

	const result = await apiRequest(`/photos/${photoId}`, "PATCH", parsed.data)
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/club/photos", "layout")
	return { status: "success", message: "Photo saved" }
}

/** Deletes a photo and returns to the list it was opened from. */
export async function deletePhoto(photoId: number, returnTo: string): Promise<FormState> {
	const result = await apiRequest(`/photos/${photoId}`, "DELETE")
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/club/photos")
	redirect(returnTo)
}
