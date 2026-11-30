"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { z } from "zod"

import {
	ANNOUNCEMENT_VISIBILITY,
	type Announcement,
	type AnnouncementVisibility,
} from "@repo/domain/types"

import { fromClubLocalInput } from "@/lib/club-time"
import type { FormState } from "@/lib/form-state"
import { invalidForm } from "@/lib/form-validation"
import { apiRequest } from "@/lib/server-api"

const BASE = "/club/announcements"

/** A datetime-local value in club time, sent to the API as UTC. */
const clubTime = (message: string) =>
	z
		.string()
		.transform((v) => fromClubLocalInput(v))
		.refine((v) => v !== null, message)

const announcementSchema = z
	.object({
		title: z.string().trim().min(1, "Enter a title").max(200, "Use at most 200 characters"),
		text: z.string().trim().min(1, "Write the announcement"),
		starts: clubTime("Choose when it starts showing"),
		expires: clubTime("Choose when it stops showing"),
		visibility: z.enum(
			Object.keys(ANNOUNCEMENT_VISIBILITY) as [AnnouncementVisibility, ...AnnouncementVisibility[]],
			{ error: "Choose who sees it" },
		),
		eventId: z
			.string()
			.transform((v) => (v ? Number(v) : null))
			.refine((v) => v === null || Number.isInteger(v), "Choose an event"),
		documentIds: z.array(z.coerce.number().int().positive()),
	})
	.refine((v) => v.expires > v.starts, {
		path: ["expires"],
		message: "Must be after it starts",
	})

export type AnnouncementField = keyof z.input<typeof announcementSchema>

function parse(formData: FormData) {
	return announcementSchema.safeParse({
		title: formData.get("title") ?? "",
		text: formData.get("text") ?? "",
		starts: formData.get("starts") ?? "",
		expires: formData.get("expires") ?? "",
		visibility: formData.get("visibility") ?? "",
		eventId: formData.get("eventId") ?? "",
		documentIds: formData.getAll("documentIds"),
	})
}

/** Adds an announcement and opens its page. */
export async function createAnnouncement(_prev: FormState, formData: FormData): Promise<FormState> {
	const parsed = parse(formData)
	if (!parsed.success) return invalidForm<AnnouncementField>(parsed.error)

	const result = await apiRequest<Announcement>("/announcements", "POST", parsed.data)
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath(BASE)
	redirect(`${BASE}/${result.data.id}`)
}

export async function updateAnnouncement(
	announcementId: number,
	_prev: FormState,
	formData: FormData,
): Promise<FormState> {
	const parsed = parse(formData)
	if (!parsed.success) return invalidForm<AnnouncementField>(parsed.error)

	const result = await apiRequest(`/announcements/${announcementId}`, "PATCH", parsed.data)
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath(BASE, "layout")
	return { status: "success", message: "Announcement saved" }
}

/** Deletes an announcement and returns to the list it was opened from. */
export async function deleteAnnouncement(
	announcementId: number,
	returnTo: string,
): Promise<FormState> {
	const result = await apiRequest(`/announcements/${announcementId}`, "DELETE")
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath(BASE)
	redirect(returnTo)
}
