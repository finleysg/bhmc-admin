"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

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

/** Records a season's result, or changes one (`damCupId`). */
export async function saveDamCup(
	damCupId: number | null,
	_prev: FormState,
	formData: FormData,
): Promise<FormState> {
	const parsed = damCupSchema.safeParse({
		season: formData.get("season") ?? "",
		goodGuys: formData.get("goodGuys") ?? "",
		badGuys: formData.get("badGuys") ?? "",
		site: formData.get("site") ?? "",
	})
	if (!parsed.success) return invalidForm<DamCupField>(parsed.error)

	const result =
		damCupId === null
			? await apiRequest("/dam-cup", "POST", parsed.data)
			: await apiRequest(`/dam-cup/${damCupId}`, "PATCH", parsed.data)
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/club/dam-cup")
	return { status: "success", message: damCupId === null ? "Result added" : "Result saved" }
}

export async function deleteDamCup(damCupId: number): Promise<FormState> {
	const result = await apiRequest(`/dam-cup/${damCupId}`, "DELETE")
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/club/dam-cup")
	return { status: "success", message: "Result deleted" }
}
