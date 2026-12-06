"use client"

import { type FormEvent, startTransition, useActionState } from "react"
import { toast } from "sonner"

import type { FormState } from "@/lib/form-state"

type Action<S extends FormState> = (prev: S, formData: FormData) => Promise<S>

/**
 * useActionState for a dialog or inline form (ADR 0005): submits through onSubmit so the
 * form keeps its values, toasts on success, and calls `onSuccess` with the result (e.g. close a
 * dialog, or go to the record the action changed).
 */
export function useFormAction<S extends FormState = FormState>(
	action: Action<S>,
	onSuccess?: (result: S) => void,
) {
	const [current, formAction, isPending] = useActionState<FormState, FormData>(
		async (prev, formData) => {
			const result = await action(prev as S, formData)
			if (result.status === "success") {
				toast.success(result.message)
				onSuccess?.(result)
			}
			return result
		},
		{ status: "idle" },
	)
	const state = current as S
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
