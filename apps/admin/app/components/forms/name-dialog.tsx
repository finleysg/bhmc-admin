"use client"

import { Button } from "@/components/shadcn/button"
import {
	Dialog,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/shadcn/dialog"
import { Field, FieldError, FieldLabel } from "@/components/shadcn/field"
import { Input } from "@/components/shadcn/input"
import type { FormState } from "@/lib/form-state"

import { useFormAction } from "./use-form-action"

interface NameDialogProps {
	open: boolean
	onOpenChange: (open: boolean) => void
	title: string
	submitLabel: string
	defaultValue?: string
	action: (prev: FormState, formData: FormData) => Promise<FormState>
}

/** A dialog with one Name field: new folder, and renaming a folder, file, or tag. */
export function NameDialog({ open, onOpenChange, ...props }: NameDialogProps) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent>
				{/* Mounted only while open, so each opening starts fresh. */}
				{open && <NameForm {...props} onDone={() => onOpenChange(false)} />}
			</DialogContent>
		</Dialog>
	)
}

function NameForm({
	title,
	submitLabel,
	defaultValue,
	action,
	onDone,
}: Omit<NameDialogProps, "open" | "onOpenChange"> & { onDone: () => void }) {
	const { error, isPending, onSubmit } = useFormAction(action, onDone)
	return (
		<form onSubmit={onSubmit} noValidate className="space-y-4">
			<DialogHeader>
				<DialogTitle>{title}</DialogTitle>
			</DialogHeader>
			<Field data-invalid={!!error}>
				<FieldLabel htmlFor="name-dialog-name">Name</FieldLabel>
				<Input
					id="name-dialog-name"
					name="name"
					defaultValue={defaultValue}
					aria-invalid={!!error}
					disabled={isPending}
					autoFocus
				/>
				<FieldError>{error}</FieldError>
			</Field>
			<DialogFooter>
				<Button type="submit" disabled={isPending}>
					{isPending ? "Saving..." : submitLabel}
				</Button>
			</DialogFooter>
		</form>
	)
}
