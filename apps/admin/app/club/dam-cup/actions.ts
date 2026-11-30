"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { z } from "zod"

import type { DamCupResult } from "@repo/domain/types"

import type { FormState } from "@/lib/form-state"
import { formNumber, invalidForm } from "@/lib/form-validation"
import { apiRequest } from "@/lib/server-api"

const points = formNumber("Enter the points").pipe(
	z
		.number()
		.min(0, "Points can't be negative")
		.max(99.5, "At most 99.5")
		.multipleOf(0.5, "Use whole or half points"),
)

const damCupSchema = z.object({
	season: formNumber("Enter a season").pipe(
		z.number().int("Enter a season").min(1900, "Enter a season").max(2100, "Enter a season"),
	),
	goodGuys: points,
	badGuys: points,
	site: z.string().trim().min(1, "Enter the site").max(30, "Use at most 30 characters"),
})

export type DamCupField = keyof z.input<typeof damCupSchema>

function parse(formData: FormData) {
	return damCupSchema.safeParse({
		season: formData.get("season") ?? "",
		goodGuys: formData.get("goodGuys") ?? "",
		badGuys: formData.get("badGuys") ?? "",
		site: formData.get("site") ?? "",
	})
}

/** Records a season's result and opens its page. */
export async function createDamCup(_prev: FormState, formData: FormData): Promise<FormState> {
	const parsed = parse(formData)
	if (!parsed.success) return invalidForm<DamCupField>(parsed.error)

	const result = await apiRequest<DamCupResult>("/dam-cup", "POST", parsed.data)
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/club/dam-cup")
	redirect(`/club/dam-cup/${result.data.id}`)
}

export async function updateDamCup(
	damCupId: number,
	_prev: FormState,
	formData: FormData,
): Promise<FormState> {
	const parsed = parse(formData)
	if (!parsed.success) return invalidForm<DamCupField>(parsed.error)

	const result = await apiRequest(`/dam-cup/${damCupId}`, "PATCH", parsed.data)
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/club/dam-cup", "layout")
	return { status: "success", message: "Result saved" }
}

/** Deletes a result and returns to the list it was opened from. */
export async function deleteDamCup(damCupId: number, returnTo: string): Promise<FormState> {
	const result = await apiRequest(`/dam-cup/${damCupId}`, "DELETE")
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/club/dam-cup")
	redirect(returnTo)
}
