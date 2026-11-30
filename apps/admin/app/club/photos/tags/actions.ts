"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { z } from "zod"

import type { Tag } from "@repo/domain/types"

import type { FormState } from "@/lib/form-state"
import { apiRequest } from "@/lib/server-api"

const tagName = z.string().trim().min(1, "Enter a name").max(40, "Use at most 40 characters")

function parse(formData: FormData) {
	return tagName.safeParse(formData.get("name") ?? "")
}

/** Adds a tag and opens its page. */
export async function createTag(_prev: FormState, formData: FormData): Promise<FormState> {
	const parsed = parse(formData)
	if (!parsed.success)
		return { status: "error", fieldErrors: { name: parsed.error.issues[0]?.message } }

	const result = await apiRequest<Tag>("/tags", "POST", { name: parsed.data })
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/club/photos", "layout")
	redirect(`/club/photos/tags/${result.data.id}`)
}

export async function renameTag(
	tagId: number,
	_prev: FormState,
	formData: FormData,
): Promise<FormState> {
	const parsed = parse(formData)
	if (!parsed.success)
		return { status: "error", fieldErrors: { name: parsed.error.issues[0]?.message } }

	const result = await apiRequest(`/tags/${tagId}`, "PATCH", { name: parsed.data })
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/club/photos", "layout")
	return { status: "success", message: "Tag renamed" }
}

/** Deletes an unused tag and returns to the list it was opened from. */
export async function deleteTag(tagId: number, returnTo: string): Promise<FormState> {
	const result = await apiRequest(`/tags/${tagId}`, "DELETE")
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/club/photos", "layout")
	redirect(returnTo)
}
