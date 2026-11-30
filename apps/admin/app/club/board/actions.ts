"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { z } from "zod"

import type { BoardMember } from "@repo/domain/types"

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

function parse(formData: FormData) {
	return boardSchema.safeParse({
		playerId: formData.get("playerId") || 0,
		role: formData.get("role") ?? "",
		termExpires: formData.get("termExpires") ?? "",
	})
}

/** Adds a board member and opens their page. */
export async function createBoardMember(_prev: FormState, formData: FormData): Promise<FormState> {
	const parsed = parse(formData)
	if (!parsed.success) return invalidForm<BoardField>(parsed.error)

	const result = await apiRequest<BoardMember>("/board-members", "POST", parsed.data)
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/club/board")
	redirect(`/club/board/${result.data.id}`)
}

export async function updateBoardMember(
	memberId: number,
	_prev: FormState,
	formData: FormData,
): Promise<FormState> {
	const parsed = parse(formData)
	if (!parsed.success) return invalidForm<BoardField>(parsed.error)

	const result = await apiRequest(`/board-members/${memberId}`, "PATCH", parsed.data)
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/club/board", "layout")
	return { status: "success", message: "Board member saved" }
}

/** Removes a board member and returns to the list it was opened from. */
export async function deleteBoardMember(memberId: number, returnTo: string): Promise<FormState> {
	const result = await apiRequest(`/board-members/${memberId}`, "DELETE")
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/club/board")
	redirect(returnTo)
}
