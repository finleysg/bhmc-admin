"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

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

/** Adds an ace, or changes one (`aceId`). */
export async function saveAce(
	aceId: number | null,
	_prev: FormState,
	formData: FormData,
): Promise<FormState> {
	const parsed = parse(formData)
	if (!parsed.success) return invalidForm<AceField>(parsed.error)

	const result =
		aceId === null
			? await apiRequest("/aces", "POST", parsed.data)
			: await apiRequest(`/aces/${aceId}`, "PATCH", parsed.data)
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/club/aces")
	return { status: "success", message: aceId === null ? "Ace added" : "Ace saved" }
}

export async function deleteAce(aceId: number): Promise<FormState> {
	const result = await apiRequest(`/aces/${aceId}`, "DELETE")
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/club/aces")
	return { status: "success", message: "Ace deleted" }
}
