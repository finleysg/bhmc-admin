"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { z } from "zod"

import { POLICY_TYPES, type Policy, type PolicyTypeCode } from "@repo/domain/types"

import type { FormState } from "@/lib/form-state"
import { invalidForm } from "@/lib/form-validation"
import { apiRequest } from "@/lib/server-api"

const policySchema = z.object({
	policyType: z.enum(Object.keys(POLICY_TYPES) as [PolicyTypeCode, ...PolicyTypeCode[]], {
		error: "Choose where it appears",
	}),
	title: z.string().trim().min(1, "Enter a title").max(120, "Use at most 120 characters"),
	description: z.string().trim().min(1, "Write the policy"),
})

export type PolicyField = keyof z.input<typeof policySchema>

function parse(formData: FormData) {
	return policySchema.safeParse({
		policyType: formData.get("policyType") ?? "",
		title: formData.get("title") ?? "",
		description: formData.get("description") ?? "",
	})
}

/** Adds a policy and opens its page. */
export async function createPolicy(_prev: FormState, formData: FormData): Promise<FormState> {
	const parsed = parse(formData)
	if (!parsed.success) return invalidForm<PolicyField>(parsed.error)

	const result = await apiRequest<Policy>("/policies", "POST", parsed.data)
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/club/policies")
	redirect(`/club/policies/${result.data.id}`)
}

export async function updatePolicy(
	policyId: number,
	_prev: FormState,
	formData: FormData,
): Promise<FormState> {
	const parsed = parse(formData)
	if (!parsed.success) return invalidForm<PolicyField>(parsed.error)

	const result = await apiRequest(`/policies/${policyId}`, "PATCH", parsed.data)
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/club/policies", "layout")
	return { status: "success", message: "Policy saved" }
}

/** Deletes a policy and returns to the list it was opened from. */
export async function deletePolicy(policyId: number, returnTo: string): Promise<FormState> {
	const result = await apiRequest(`/policies/${policyId}`, "DELETE")
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/club/policies")
	redirect(returnTo)
}
