import { AddPlayersPayments, DirectPaymentMethods } from "@repo/domain/types"
import { z } from "zod"

const id = z.number().int().positive()
/** Slot ids, one per player, each given once. */
export const slotIdsSchema = z
	.array(id)
	.min(1, "Choose at least one player")
	.refine((v) => new Set(v).size === v.length, "Each slot may be given once")

export const dropSchema = z.object({
	slotIds: slotIdsSchema,
	refundFeeIds: z.array(id).default([]),
})

export const moveSchema = z.object({
	slotIds: slotIdsSchema,
	holeId: id,
	startingOrder: z.number().int().nonnegative(),
})

export const replaceSchema = z.object({ slotId: id, playerId: id })

export const swapSchema = z
	.object({ slotAId: id, slotBId: id })
	.refine((v) => v.slotAId !== v.slotBId, "Choose two different slots")

export const notesSchema = z.object({
	notes: z
		.string()
		.trim()
		.transform((v) => (v === "" ? null : v))
		.nullable(),
})

/** A member drops players of their own group; the server decides any refund. */
export const memberDropSchema = z.object({ slotIds: slotIdsSchema })

/** A member moves their whole group. */
export const memberMoveSchema = z.object({
	holeId: id,
	startingOrder: z.number().int().nonnegative(),
})

export const addSchema = z.object({
	players: z
		.array(z.object({ playerId: id, feeIds: z.array(id).default([]) }))
		.min(1, "Choose at least one player")
		.refine(
			(v) => new Set(v.map((p) => p.playerId)).size === v.length,
			"Each player may be added once",
		),
	start: z.object({ holeId: id, startingOrder: z.number().int().nonnegative() }).optional(),
	sessionId: id.nullable().optional(),
	payment: z.enum(AddPlayersPayments),
	paidBy: z.enum(DirectPaymentMethods).optional(),
	expiresHours: z.number().int().min(1).max(336).default(24),
	notes: z
		.string()
		.trim()
		.max(2000)
		.transform((v) => (v === "" ? null : v))
		.nullable()
		.default(null),
})
