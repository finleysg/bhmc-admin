"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import type {
	DropPlayersResult,
	MovePlayersResult,
	ReplacePlayerResult,
	SwapPlayersResult,
} from "@repo/domain/types"

import type { FormState } from "@/lib/form-state"
import { apiRequest } from "@/lib/server-api"

/** A Server Action's outcome, with the group the players are in afterwards (a move can change it). */
export interface PlayerActionState extends FormState {
	registrationId?: number
}

const id = z.coerce.number().int().positive()
const ids = (formData: FormData, name: string) => formData.getAll(name).map(String)
const text = (formData: FormData, name: string) => {
	const value = formData.get(name)
	return typeof value === "string" ? value : ""
}

const groupPath = (eventId: number, registrationId: number) =>
	`/events/${eventId}/groups/${registrationId}`

const done = (eventId: number, message: string, registrationId?: number): PlayerActionState => {
	revalidatePath(`/events/${eventId}/players`, "layout")
	return { status: "success", message, registrationId }
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`

/** Sets the group's notes; blank clears them. */
export async function updateNotes(
	eventId: number,
	registrationId: number,
	_prev: FormState,
	formData: FormData,
): Promise<FormState> {
	const notes = text(formData, "notes").trim()
	if (notes.length > 2000) {
		return { status: "error", fieldErrors: { notes: "Use at most 2,000 characters" } }
	}
	const result = await apiRequest(`${groupPath(eventId, registrationId)}/notes`, "PUT", {
		notes: notes || null,
	})
	if (!result.ok) return { status: "error", message: result.message }
	return done(eventId, notes ? "Notes saved" : "Notes cleared")
}

const dropSchema = z.object({
	slotIds: z.array(id).min(1, "Choose at least one player"),
	refundFeeIds: z.array(id),
})

/** Drops the chosen players, refunding the chosen Stripe fees first. */
export async function dropPlayers(
	eventId: number,
	registrationId: number,
	_prev: PlayerActionState,
	formData: FormData,
): Promise<PlayerActionState> {
	const parsed = dropSchema.safeParse({
		slotIds: ids(formData, "slotId"),
		refundFeeIds: ids(formData, "refundFeeId"),
	})
	if (!parsed.success) {
		return { status: "error", fieldErrors: { slotId: parsed.error.issues[0].message } }
	}
	const result = await apiRequest<DropPlayersResult>(
		`${groupPath(eventId, registrationId)}/drop`,
		"POST",
		parsed.data,
	)
	if (!result.ok) return { status: "error", message: result.message }
	const refunded = result.data.refunds.reduce((sum, r) => sum + r.amount, 0)
	return done(
		eventId,
		`Dropped ${plural(result.data.droppedCount, "player")}` +
			(refunded ? `, refunded $${refunded.toFixed(2)}` : ""),
		registrationId,
	)
}

const moveSchema = z.object({
	slotIds: z.array(id).min(1, "Choose at least one player"),
	start: z.string().regex(/^\d+:\d+$/, "Choose a start"),
})

/** Moves the chosen players to a start ("holeId:startingOrder"). */
export async function movePlayers(
	eventId: number,
	registrationId: number,
	_prev: PlayerActionState,
	formData: FormData,
): Promise<PlayerActionState> {
	const parsed = moveSchema.safeParse({
		slotIds: ids(formData, "slotId"),
		start: text(formData, "start"),
	})
	if (!parsed.success) {
		const fieldErrors: Record<string, string> = {}
		for (const issue of parsed.error.issues) {
			fieldErrors[issue.path[0] === "start" ? "start" : "slotId"] ??= issue.message
		}
		return { status: "error", fieldErrors }
	}
	const [holeId, startingOrder] = parsed.data.start.split(":").map(Number)
	const result = await apiRequest<MovePlayersResult>(
		`${groupPath(eventId, registrationId)}/move`,
		"POST",
		{ slotIds: parsed.data.slotIds, holeId, startingOrder },
	)
	if (!result.ok) return { status: "error", message: result.message }
	return done(
		eventId,
		`Moved ${plural(result.data.movedCount, "player")}`,
		result.data.registrationId,
	)
}

const replaceSchema = z.object({
	slotId: id.catch(0).pipe(z.number().positive("Choose the player to replace")),
	playerId: id.catch(0).pipe(z.number().positive("Choose the replacement")),
})

/** Puts the chosen player in the slot. */
export async function replacePlayer(
	eventId: number,
	registrationId: number,
	_prev: PlayerActionState,
	formData: FormData,
): Promise<PlayerActionState> {
	const parsed = replaceSchema.safeParse({
		slotId: formData.get("slotId"),
		playerId: formData.get("playerId"),
	})
	if (!parsed.success) {
		const fieldErrors: Record<string, string> = {}
		for (const issue of parsed.error.issues) fieldErrors[String(issue.path[0])] ??= issue.message
		return { status: "error", fieldErrors }
	}
	const result = await apiRequest<ReplacePlayerResult>(
		`${groupPath(eventId, registrationId)}/replace`,
		"POST",
		parsed.data,
	)
	if (!result.ok) return { status: "error", message: result.message }
	const difference = result.data.greenFeeDifference
	return done(
		eventId,
		"Player replaced" +
			(difference ? `. Greens fee difference: $${difference.toFixed(2)} (not charged)` : ""),
		registrationId,
	)
}

const swapSchema = z.object({
	slotAId: id.catch(0).pipe(z.number().positive("Choose a player from this group")),
	slotBId: id.catch(0).pipe(z.number().positive("Choose the player to swap with")),
})

/** Swaps a player of this group with a player of another group. */
export async function swapPlayers(
	eventId: number,
	registrationId: number,
	_prev: PlayerActionState,
	formData: FormData,
): Promise<PlayerActionState> {
	const parsed = swapSchema.safeParse({
		slotAId: formData.get("slotId"),
		slotBId: formData.get("otherSlotId"),
	})
	if (!parsed.success) {
		const fieldErrors: Record<string, string> = {}
		for (const issue of parsed.error.issues) {
			fieldErrors[issue.path[0] === "slotAId" ? "slotId" : "otherSlotId"] ??= issue.message
		}
		return { status: "error", fieldErrors }
	}
	const result = await apiRequest<SwapPlayersResult>(`/events/${eventId}/swap`, "POST", parsed.data)
	if (!result.ok) return { status: "error", message: result.message }
	return done(
		eventId,
		`Swapped ${result.data.playerAName} and ${result.data.playerBName}`,
		registrationId,
	)
}
