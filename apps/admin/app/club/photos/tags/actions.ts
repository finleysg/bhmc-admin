"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import type { FormState } from "@/lib/form-state"
import { apiRequest } from "@/lib/server-api"

const tagName = z.string().trim().min(1, "Enter a name").max(40, "Use at most 40 characters")

function revalidate() {
	revalidatePath("/club/photos/tags")
	revalidatePath("/club/photos")
}

export async function createTag(_prev: FormState, formData: FormData): Promise<FormState> {
	const parsed = tagName.safeParse(formData.get("name") ?? "")
	if (!parsed.success) return { status: "error", message: parsed.error.issues[0]?.message }

	const result = await apiRequest("/tags", "POST", { name: parsed.data })
	if (!result.ok) return { status: "error", message: result.message }

	revalidate()
	return { status: "success", message: "Tag added" }
}

export async function renameTag(
	id: number,
	_prev: FormState,
	formData: FormData,
): Promise<FormState> {
	const parsed = tagName.safeParse(formData.get("name") ?? "")
	if (!parsed.success) return { status: "error", message: parsed.error.issues[0]?.message }

	const result = await apiRequest(`/tags/${id}`, "PATCH", { name: parsed.data })
	if (!result.ok) return { status: "error", message: result.message }

	revalidate()
	return { status: "success", message: "Tag renamed" }
}

export async function deleteTag(id: number): Promise<FormState> {
	const result = await apiRequest(`/tags/${id}`, "DELETE")
	if (!result.ok) return { status: "error", message: result.message }

	revalidate()
	return { status: "success", message: "Tag deleted" }
}
