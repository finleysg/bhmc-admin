"use client"

import type { ReactNode } from "react"

import { Alert, AlertDescription } from "@/components/shadcn/alert"
import { Button } from "@/components/shadcn/button"
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/shadcn/dialog"
import type { FormState } from "@/lib/form-state"

import { useFormAction } from "./use-form-action"

interface FormDialogProps {
	open: boolean
	onOpenChange: (open: boolean) => void
	title: string
	description?: string
	submitLabel: string
	action: (prev: FormState, formData: FormData) => Promise<FormState>
	/** The form's fields, given the field errors and whether it's saving. */
	children: (props: { errors: Partial<Record<string, string>>; isPending: boolean }) => ReactNode
}

/** A dialog holding a form that saves through a Server Action (ADR 0005). */
export function FormDialog({ open, onOpenChange, ...props }: FormDialogProps) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent>
				{/* Mounted only while open, so each opening starts fresh. */}
				{open && <DialogForm {...props} onDone={() => onOpenChange(false)} />}
			</DialogContent>
		</Dialog>
	)
}

function DialogForm({
	title,
	description,
	submitLabel,
	action,
	children,
	onDone,
}: Omit<FormDialogProps, "open" | "onOpenChange"> & { onDone: () => void }) {
	const { state, isPending, onSubmit } = useFormAction(action, onDone)
	const errors = state.fieldErrors ?? {}
	const formError = state.status === "error" && !state.fieldErrors ? state.message : undefined

	return (
		<form onSubmit={onSubmit} noValidate className="space-y-4">
			<DialogHeader>
				<DialogTitle>{title}</DialogTitle>
				{description && <DialogDescription>{description}</DialogDescription>}
			</DialogHeader>
			{children({ errors, isPending })}
			{formError && (
				<Alert variant="destructive">
					<AlertDescription>{formError}</AlertDescription>
				</Alert>
			)}
			<DialogFooter>
				<Button type="submit" disabled={isPending}>
					{isPending ? "Saving..." : submitLabel}
				</Button>
			</DialogFooter>
		</form>
	)
}
