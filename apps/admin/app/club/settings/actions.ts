"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import type { AdminSettingView } from "@repo/domain/types"

import type { FormState } from "@/lib/form-state"
import { apiRequest } from "@/lib/server-api"

const integerValue = z
	.string()
	.trim()
	.min(1, "Enter a value")
	.transform(Number)
	.pipe(z.number({ error: "Enter a whole number" }).int("Enter a whole number"))

/** Addresses separated by new lines, commas, or spaces; blanks dropped. */
const emailList = z
	.string()
	.transform((text) => text.split(/[\s,;]+/).filter(Boolean))
	.pipe(z.array(z.email({ error: (issue) => `"${String(issue.input)}" is not an email address` })))

/** Saves one setting. The API checks the setting's own limits. */
export async function updateSetting(
	key: string,
	type: AdminSettingView["type"],
	_prev: FormState,
	formData: FormData,
): Promise<FormState> {
	const raw = formData.get("value") ?? ""
	const parsed = type === "emails" ? emailList.safeParse(raw) : integerValue.safeParse(raw)
	if (!parsed.success) return { status: "error", message: parsed.error.issues[0]?.message }

	const result = await apiRequest(`/settings/${encodeURIComponent(key)}`, "PUT", {
		value: parsed.data,
	})
	if (!result.ok) return { status: "error", message: result.message }

	revalidatePath("/club/settings")
	return { status: "success", message: "Setting saved" }
}
