"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { z } from "zod"

import type { Ace } from "@repo/domain/types"

import type { FormState } from "@/lib/form-state"
import { formNumber, invalidForm } from "@/lib/form-validation"
import { apiRequest } from "@/lib/server-api"

const aceSchema = z.object({
	season: formNumber("Enter a season").pipe(
		z.number().int("Enter a season").min(1900, "Enter a season").max(2100, "Enter a season"),
	),
	holeName: z.string().trim().min(1, "Enter the hole").max(30, "Use at most 30 characters"),
	playerId: z.coerce.number({ error: "Choose a player" }).int().positive("Choose a player"),
	shotDate: z
		.string()
		.trim()
		.transform((v) => v || null)
		.pipe(z.iso.date({ error: "Enter a date" }).nullable()),
})

export type AceField = keyof z.input<typeof aceSchema>

function parse(formData: FormData) {
	return aceSchema.safeParse({
		season: formData.get("season") ?? "",
		holeName: formData.get("holeName") ?? "",
		playerId: formData.get("playerId") || 0,
		shotDate: formData.get("shotDate") ?? "",
	})
}

/** Records an ace and opens its page. */
export async function createAce(_prev: FormState, formData: FormData): Promise<FormState> {
	const parsed = parse(formData)
	if (!parsed.success) return invalidForm<AceField>(parsed.error)

	const result = await apiRequest<Ace>("/aces", "POST", parsed.data)
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/club/aces")
	redirect(`/club/aces/${result.data.id}`)
}

/** Saves changes to an ace. */
export async function updateAce(
	aceId: number,
	_prev: FormState,
	formData: FormData,
): Promise<FormState> {
	const parsed = parse(formData)
	if (!parsed.success) return invalidForm<AceField>(parsed.error)

	const result = await apiRequest(`/aces/${aceId}`, "PATCH", parsed.data)
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/club/aces", "layout")
	return { status: "success", message: "Ace saved" }
}

/** Deletes an ace and returns to the list it was opened from. */
export async function deleteAce(aceId: number, returnTo: string): Promise<FormState> {
	const result = await apiRequest(`/aces/${aceId}`, "DELETE")
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/club/aces")
	redirect(returnTo)
}
