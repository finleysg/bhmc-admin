"use server"

import { revalidatePath } from "next/cache"

import { formatCurrency } from "@repo/domain/functions"
import type { RecordCashInput } from "@repo/domain/types"

import type { FormState } from "@/lib/form-state"
import { apiRequest } from "@/lib/server-api"

/** Records cash a player paid at the tee. */
export async function recordCash(
	eventId: number,
	slotId: number,
	input: RecordCashInput,
): Promise<FormState> {
	const result = await apiRequest<void>(`/check-in/${eventId}/slots/${slotId}/cash`, "POST", input)
	// Refreshed either way: a refusal means the player's fees changed.
	revalidatePath(`/check-in/${eventId}`)
	if (!result.ok) return { status: "error", message: result.message }
	return { status: "success", message: `${formatCurrency(input.amount)} cash recorded` }
}

/** Undoes cash recorded by mistake. */
export async function undoCash(eventId: number, paymentId: number): Promise<FormState> {
	const result = await apiRequest<void>(`/check-in/${eventId}/cash/${paymentId}`, "DELETE")
	revalidatePath(`/check-in/${eventId}`)
	if (!result.ok) return { status: "error", message: result.message }
	return { status: "success", message: "Cash payment undone" }
}
