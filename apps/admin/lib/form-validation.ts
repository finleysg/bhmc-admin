import { z } from "zod"

import type { FormState } from "./form-state"

/** The FormState for a form that failed validation: the first problem with each field. */
export function invalidForm<Field extends string>(error: z.ZodError): FormState<Field> {
	const fieldErrors: Partial<Record<Field, string>> = {}
	for (const issue of error.issues) {
		const field = issue.path[0] as Field
		fieldErrors[field] ??= issue.message
	}
	return { status: "error", message: "Please fix the highlighted fields.", fieldErrors }
}

/** A number typed into a form field: a blank field is missing (not 0), with `message`. */
export function formNumber(message: string) {
	return z.preprocess(
		(v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
		z.coerce.number({ error: message }),
	)
}
