"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import type { FormState } from "@/lib/form-state"
import { formNumber, invalidForm } from "@/lib/form-validation"
import { apiRequest } from "@/lib/server-api"

const boardSchema = z.object({
	playerId: z.coerce.number({ error: "Choose a player" }).int().positive("Choose a player"),
	role: z.string().trim().min(1, "Enter a role").max(40, "Use at most 40 characters"),
	termExpires: formNumber("Enter a season").pipe(
		z.number().int("Enter a season").min(1900, "Enter a season").max(2100, "Enter a season"),
	),
})

export type BoardField = keyof z.input<typeof boardSchema>

/** Adds a board member, or changes one (`memberId`). */
export async function saveBoardMember(
	memberId: number | null,
	_prev: FormState,
	formData: FormData,
): Promise<FormState> {
	const parsed = boardSchema.safeParse({
		playerId: formData.get("playerId") || 0,
		role: formData.get("role") ?? "",
		termExpires: formData.get("termExpires") ?? "",
	})
	if (!parsed.success) return invalidForm<BoardField>(parsed.error)

	const result =
		memberId === null
			? await apiRequest("/board-members", "POST", parsed.data)
			: await apiRequest(`/board-members/${memberId}`, "PATCH", parsed.data)
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/club/board")
	return {
		status: "success",
		message: memberId === null ? "Board member added" : "Board member saved",
	}
}

export async function deleteBoardMember(memberId: number): Promise<FormState> {
	const result = await apiRequest(`/board-members/${memberId}`, "DELETE")
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/club/board")
	return { status: "success", message: "Board member removed" }
}
