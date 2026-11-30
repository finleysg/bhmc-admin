"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import type { FormState } from "@/lib/form-state"
import { invalidForm } from "@/lib/form-validation"
import { apiRequest } from "@/lib/server-api"

const pageContentSchema = z.object({
	title: z.string().trim().max(120, "Use at most 120 characters"),
	content: z.string().trim().min(1, "Write the content"),
})

export type PageContentField = keyof z.input<typeof pageContentSchema>

/** Saves a page content's title and text. A blank title shows no heading. */
export async function updatePageContent(
	pageContentId: number,
	_prev: FormState,
	formData: FormData,
): Promise<FormState> {
	const parsed = pageContentSchema.safeParse({
		title: formData.get("title") ?? "",
		content: formData.get("content") ?? "",
	})
	if (!parsed.success) return invalidForm<PageContentField>(parsed.error)

	const result = await apiRequest(`/page-content/${pageContentId}`, "PATCH", {
		title: parsed.data.title || null,
		content: parsed.data.content,
	})
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/club/page-content", "layout")
	return { status: "success", message: "Page content saved" }
}
