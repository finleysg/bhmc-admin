"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { z } from "zod"

import {
	AddPlayersPayments,
	DirectPaymentMethods,
	type AddPlayersInput,
	type AddPlayersResult,
} from "@repo/domain/types"

import type { FormState } from "@/lib/form-state"
import { apiRequest } from "@/lib/server-api"

const text = (formData: FormData, name: string) => {
	const value = formData.get(name)
	return typeof value === "string" ? value : ""
}

const addSchema = z.object({
	playerIds: z.array(z.coerce.number().int().positive()).min(1, "Add at least one player"),
	start: z
		.string()
		.regex(/^\d+:\d+$/, "Choose a start")
		.optional(),
	payment: z.enum(AddPlayersPayments, { error: "Choose how the fees are paid" }),
	paidBy: z.enum(DirectPaymentMethods, { error: "Choose how they were paid" }).optional(),
	expiresHours: z.coerce
		.number({ error: "Enter the hours" })
		.int("Enter whole hours")
		.min(1, "At least 1 hour")
		.max(336, "At most 336 hours (2 weeks)"),
	notes: z.string().trim().max(2000, "Use at most 2,000 characters"),
})

export type AddPlayersField =
	"playerIds" | "start" | "payment" | "paidBy" | "expiresHours" | "notes"

/**
 * Adds the players as a new group and opens it. Each player's fees come from their "fee-<id>"
 * checkboxes; `start` ("holeId:startingOrder") is given where players choose one.
 */
export async function addPlayers(
	eventId: number,
	canChoose: boolean,
	_prev: FormState,
	formData: FormData,
): Promise<FormState> {
	const parsed = addSchema.safeParse({
		playerIds: formData.getAll("playerId").map(String),
		start: canChoose ? text(formData, "start") : undefined,
		payment: text(formData, "payment"),
		paidBy: formData.get("payment") === "paid" ? text(formData, "paidBy") : undefined,
		expiresHours: text(formData, "expiresHours") || "24",
		notes: text(formData, "notes"),
	})
	if (!parsed.success) {
		const fieldErrors: Partial<Record<AddPlayersField, string>> = {}
		for (const issue of parsed.error.issues) {
			fieldErrors[issue.path[0] as AddPlayersField] ??= issue.message
		}
		return { status: "error", message: "Check the highlighted fields", fieldErrors }
	}
	const { playerIds, start, payment, paidBy, expiresHours, notes } = parsed.data
	const body: AddPlayersInput = {
		players: playerIds.map((playerId) => ({
			playerId,
			feeIds: formData.getAll(`fee-${playerId}`).map(Number),
		})),
		...(start
			? {
					start: {
						holeId: Number(start.split(":")[0]),
						startingOrder: Number(start.split(":")[1]),
					},
				}
			: {}),
		payment,
		...(paidBy ? { paidBy } : {}),
		expiresHours,
		notes: notes || null,
	}
	const result = await apiRequest<AddPlayersResult>(`/events/${eventId}/players`, "POST", body)
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath(`/events/${eventId}/players`, "layout")
	redirect(`/events/${eventId}/players/${result.data.registrationId}`)
}
