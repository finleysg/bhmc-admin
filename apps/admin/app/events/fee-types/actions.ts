"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { z } from "zod"

import { FeeRestrictionChoices, type FeeTypeUsage, PayoutTypeChoices } from "@repo/domain/types"

import type { FormState } from "@/lib/form-state"
import { invalidForm } from "@/lib/form-validation"
import { apiRequest } from "@/lib/server-api"

const feeTypeSchema = z.object({
	name: z.string().trim().min(1, "Enter a name").max(30, "Use at most 30 characters"),
	code: z.string().trim().min(1, "Enter a code").max(3, "Use at most 3 characters"),
	payout: z.enum(PayoutTypeChoices, { error: "Choose a payout type" }),
	restriction: z.enum(FeeRestrictionChoices, { error: "Choose who it applies to" }),
})

export type FeeTypeField = keyof z.input<typeof feeTypeSchema>

function parse(formData: FormData) {
	return feeTypeSchema.safeParse({
		name: formData.get("name") ?? "",
		code: formData.get("code") ?? "",
		payout: formData.get("payout") ?? "",
		restriction: formData.get("restriction") ?? "",
	})
}

/** Adds a fee type and opens its page. */
export async function createFeeType(_prev: FormState, formData: FormData): Promise<FormState> {
	const parsed = parse(formData)
	if (!parsed.success) return invalidForm<FeeTypeField>(parsed.error)

	const result = await apiRequest<FeeTypeUsage>("/fee-types", "POST", parsed.data)
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/events/fee-types")
	redirect(`/events/fee-types/${result.data.id}`)
}

export async function updateFeeType(
	feeTypeId: number,
	_prev: FormState,
	formData: FormData,
): Promise<FormState> {
	const parsed = parse(formData)
	if (!parsed.success) return invalidForm<FeeTypeField>(parsed.error)

	const result = await apiRequest(`/fee-types/${feeTypeId}`, "PATCH", parsed.data)
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/events/fee-types", "layout")
	return { status: "success", message: "Fee type saved" }
}

/** Deletes an unused fee type and returns to the list it was opened from. */
export async function deleteFeeType(feeTypeId: number, returnTo: string): Promise<FormState> {
	const result = await apiRequest(`/fee-types/${feeTypeId}`, "DELETE")
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/events/fee-types")
	redirect(returnTo)
}
