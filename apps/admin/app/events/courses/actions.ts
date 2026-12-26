"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { z } from "zod"

import type { CourseRecord } from "@repo/domain/types"

import type { FormState } from "@/lib/form-state"
import { invalidForm } from "@/lib/form-validation"
import { apiRequest } from "@/lib/server-api"

const color = z
	.string()
	.trim()
	.regex(/^(#[0-9a-f]{6})?$/i, "Use a color like #16a34a, or leave it blank")
	.transform((v) => v || null)

const courseSchema = z.object({
	name: z.string().trim().min(1, "Enter a name").max(100, "Use at most 100 characters"),
	numberOfHoles: z.enum(["9", "18"], { error: "Choose 9 or 18" }).transform(Number),
	color,
})

function read(formData: FormData) {
	return {
		name: formData.get("name") ?? "",
		numberOfHoles: formData.get("numberOfHoles") ?? "",
		color: formData.get("color") ?? "",
	}
}

/** Adds a course and opens its page. */
export async function createCourse(_prev: FormState, formData: FormData): Promise<FormState> {
	const parsed = courseSchema.safeParse(read(formData))
	if (!parsed.success) return invalidForm(parsed.error)

	const result = await apiRequest<CourseRecord>("/course-records", "POST", parsed.data)
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/events/courses")
	redirect(`/events/courses/${result.data.id}`)
}

/** Saves a course and the colors of its tees, whose fields are named `tee-<id>`. */
export async function updateCourse(
	courseId: number,
	teeIds: number[],
	_prev: FormState,
	formData: FormData,
): Promise<FormState> {
	const schema = courseSchema.extend(Object.fromEntries(teeIds.map((id) => [`tee-${id}`, color])))
	const parsed = schema.safeParse({
		...read(formData),
		...Object.fromEntries(teeIds.map((id) => [`tee-${id}`, formData.get(`tee-${id}`) ?? ""])),
	})
	if (!parsed.success) return invalidForm(parsed.error)

	const data = parsed.data as z.output<typeof courseSchema> & Record<string, string | null>
	const result = await apiRequest(`/course-records/${courseId}`, "PATCH", {
		name: data.name,
		numberOfHoles: data.numberOfHoles,
		color: data.color,
		tees: teeIds.map((id) => ({ id, color: data[`tee-${id}`] })),
	})
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/events/courses", "layout")
	return { status: "success", message: "Course saved" }
}
