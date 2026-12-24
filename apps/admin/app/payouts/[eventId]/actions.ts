"use server"

import { revalidatePath } from "next/cache"

import type { PayoutMethod } from "@repo/domain/types"

import type { FormState } from "@/lib/form-state"
import { apiRequest } from "@/lib/server-api"

/** Marks credit payouts posted, or cash payouts delivered. Only superusers can skip the emails. */
export async function settlePayouts(
	eventId: number,
	method: PayoutMethod,
	notify: boolean,
): Promise<FormState> {
	const result = await apiRequest(`/events/${eventId}/payouts/settle`, "POST", { method, notify })
	// Refreshed either way: a refusal usually means someone else changed them.
	revalidatePath("/payouts", "layout")
	if (!result.ok) return { status: "error", message: result.message }
	return {
		status: "success",
		message: method === "Credit" ? "Credit marked posted" : "Cash marked delivered",
	}
}

/** Puts off everyone's reminder emails about these payouts. */
export async function snoozePayouts(
	eventId: number,
	method: PayoutMethod,
	days: number,
): Promise<FormState> {
	const result = await apiRequest(`/events/${eventId}/payouts/snooze`, "POST", { method, days })
	revalidatePath("/payouts", "layout")
	if (!result.ok) return { status: "error", message: result.message }
	return { status: "success", message: `Reminders are off for ${days} day${days === 1 ? "" : "s"}` }
}

/** Returns settled payouts to Confirmed (superusers only). */
export async function reversePayouts(
	eventId: number,
	method: PayoutMethod,
	reason: string,
): Promise<FormState> {
	const result = await apiRequest(`/events/${eventId}/payouts/reverse`, "POST", { method, reason })
	revalidatePath("/payouts", "layout")
	if (!result.ok) return { status: "error", message: result.message }
	return { status: "success", message: "Payouts returned to Confirmed" }
}
