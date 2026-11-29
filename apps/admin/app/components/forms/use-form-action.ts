"use client"

import { type FormEvent, startTransition, useActionState } from "react"
import { toast } from "sonner"

import type { FormState } from "@/lib/form-state"

type Action = (prev: FormState, formData: FormData) => Promise<FormState>

/**
 * useActionState for a dialog or inline form (ADR 0005): submits through onSubmit so the
 * form keeps its values, toasts on success, and calls `onSuccess` (e.g. close a dialog).
 */
export function useFormAction(action: Action, onSuccess?: () => void) {
	const [state, formAction, isPending] = useActionState(
		async (prev: FormState, formData: FormData) => {
			const result = await action(prev, formData)
			if (result.status === "success") {
				toast.success(result.message)
				onSuccess?.()
			}
			return result
		},
		{ status: "idle" },
	)
	const onSubmit = (e: FormEvent<HTMLFormElement>) => {
		e.preventDefault()
		const formData = new FormData(e.currentTarget)
		startTransition(() => formAction(formData))
	}
	/** Submits a FormData built in code, for controls that aren't a form. */
	const submit = (formData: FormData) => startTransition(() => formAction(formData))
	const error = state.status === "error" ? state.message : undefined
	return { state, error, isPending, onSubmit, submit }
}
