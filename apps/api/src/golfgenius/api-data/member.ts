import { z } from "zod"

/**
 * Schema for Golf Genius member data returned from the Create or
 * Update Member API endpoints. Ignores the rounds array.
 * Uses catchall to allow the custom fields returned by the API.
 */
export const GgRegistrationSchema = z.object({
	member_id: z.number(),
	member_id_str: z.string(),
	external_id: z.string(),
	last_name: z.string(),
	first_name: z.string().nullable(),
	email: z.string().nullable(),
	gender: z.string().nullable(),
	handicap_index: z.string().nullable(),
	handicap_network_id: z.string().nullable(),
	custom_fields: z.record(z.string(), z.unknown()), // Catchall collection for dynamic custom fields
})

/**
 * Schema for Golf Genius handicap data
 * Contains handicap network information and index values
 * Uses catchall to allow additional unvalidated properties
 */
export const GgHandicapSchema = z.object({
	// Golfers added without a GHIN (guests, hand entries) have none.
	handicap_network_id: z.string().nullable(),
	handicap_index: z.string(),
	nine_hole_handicap_index: z.string(),
})

/**
 * Schema for Golf Genius member data
 * Contains participant/registration information for an event
 * Uses catchall to allow additional unvalidated properties
 */
export const GgMemberSchema = z.object({
	id: z.string(),
	name: z.string(),
	email: z.string().nullable(),
	last_name: z.string(),
	first_name: z.string().nullable(),
	event_id: z.string(),
	member_card_id: z.string(),
	external_id: z.string().nullable(),
	// Removed golfers can still be listed, flagged deleted.
	deleted: z.boolean().optional(),
	handicap: GgHandicapSchema,
	custom_fields: z.record(z.string(), z.unknown()), // Catchall collection for dynamic custom fields
})

/**
 * Schema for Golf Genius member API response wrapper
 * Each member object is wrapped in a "member" property
 */
export const GgMemberWrapperSchema = z.object({
	member: GgMemberSchema,
})

/**
 * Schema for Golf Genius members API response
 * The API returns an array of wrapped member objects
 */
export const GgMembersResponseSchema = z.array(GgMemberWrapperSchema)

export type GgHandicap = z.infer<typeof GgHandicapSchema>
export type GgMember = z.infer<typeof GgMemberSchema>
export type GgMemberWrapper = z.infer<typeof GgMemberWrapperSchema>
export type GgMembersResponse = z.infer<typeof GgMembersResponseSchema>
export type GgRegistration = z.infer<typeof GgRegistrationSchema>

/**
 * Payload for syncing our member data to Golf Genius
 */
export interface GgRegistrationData {
	external_id: string | number
	last_name: string
	first_name: string
	email: string
	gender: string // always "M" for us
	handicap_network_id?: string | null // ghin
	rounds: string[] // array of round ids
	custom_fields: Record<string, string | null>
}
