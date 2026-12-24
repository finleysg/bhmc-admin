"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { formatCurrency } from "@repo/domain/functions"
import { type CreateDirectPayment, DirectPaymentMethods } from "@repo/domain/types"

import type { FormState } from "@/lib/form-state"
import { formNumber, invalidForm } from "@/lib/form-validation"
import { apiRequest } from "@/lib/server-api"

const paymentSchema = z.object({
	method: z.enum(DirectPaymentMethods, { error: "Choose how it was paid" }),
	amount: formNumber("Enter the amount").pipe(
		z
			.number()
			.positive("Enter an amount above zero")
			.max(99_999.99, "That amount is too large")
			.refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, "Use whole cents"),
	),
	paidBy: z.string().trim().min(2, "Say who paid").max(100, "Use at most 100 characters"),
	note: z.string().trim().min(5, "Say what it was for").max(500, "Use at most 500 characters"),
})

export type DirectPaymentField = keyof z.input<typeof paymentSchema>

/** Records money paid directly in an unusual situation. */
export async function recordDirectPayment(
	eventId: number,
	_prev: FormState,
	formData: FormData,
): Promise<FormState> {
	const parsed = paymentSchema.safeParse({
		method: formData.get("method") ?? "",
		amount: formData.get("amount") ?? "",
		paidBy: formData.get("paidBy") ?? "",
		note: formData.get("note") ?? "",
	})
	if (!parsed.success) return invalidForm<DirectPaymentField>(parsed.error)

	const body: CreateDirectPayment = parsed.data
	const result = await apiRequest(`/events/${eventId}/direct-payments`, "POST", body)
	if (!result.ok) return { status: "error", message: result.message }
	revalidatePath(`/events/${eventId}/direct-payments`)
	return { status: "success", message: `${formatCurrency(body.amount)} (${body.method}) recorded` }
}

/** Voids an entry recorded by mistake. */
export async function voidDirectPayment(
	eventId: number,
	entryId: number,
	_prev: FormState,
	formData: FormData,
): Promise<FormState> {
	const parsed = z.string().trim().min(5).max(500).safeParse(formData.get("reason"))
	if (!parsed.success) return { status: "error", message: "Say why it is being voided" }
	const reason = parsed.data
	const result = await apiRequest(`/events/${eventId}/direct-payments/${entryId}/void`, "POST", {
		reason,
	})
	if (!result.ok) return { status: "error", message: result.message }
	revalidatePath(`/events/${eventId}/direct-payments`)
	return { status: "success", message: "Payment voided" }
}
