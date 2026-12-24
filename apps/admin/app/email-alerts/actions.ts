"use server"

import { revalidatePath } from "next/cache"

import type { FormState } from "@/lib/form-state"
import { apiRequest } from "@/lib/server-api"

/** Saves which alerts the signed-in admin gets. The API checks the names. */
export async function updateEmailAlerts(_prev: FormState, formData: FormData): Promise<FormState> {
	const result = await apiRequest("/alerts/subscriptions", "PUT", {
		alerts: formData.getAll("alerts"),
	})
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/email-alerts")
	return { status: "success", message: "Email alerts saved" }
}
