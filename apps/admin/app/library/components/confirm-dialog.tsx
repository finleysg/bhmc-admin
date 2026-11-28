"use client"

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

interface ConfirmDialogProps {
	open: boolean
	onOpenChange: (open: boolean) => void
	title: string
	description: string
	confirmLabel: string
	action: (prev: FormState, formData: FormData) => Promise<FormState>
}

/** Confirms a destructive action, such as sending something to Trash. */
export function ConfirmDialog({ open, onOpenChange, ...props }: ConfirmDialogProps) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent>
				{open && <ConfirmForm {...props} onDone={() => onOpenChange(false)} />}
			</DialogContent>
		</Dialog>
	)
}

function ConfirmForm({
	title,
	description,
	confirmLabel,
	action,
	onDone,
}: Omit<ConfirmDialogProps, "open" | "onOpenChange"> & { onDone: () => void }) {
	const { error, isPending, onSubmit } = useFormAction(action, onDone)
	return (
		<form onSubmit={onSubmit} className="space-y-4">
			<DialogHeader>
				<DialogTitle>{title}</DialogTitle>
				<DialogDescription>{description}</DialogDescription>
			</DialogHeader>
			{error && (
				<Alert variant="destructive">
					<AlertDescription>{error}</AlertDescription>
				</Alert>
			)}
			<DialogFooter>
				<Button type="submit" variant="destructive" disabled={isPending}>
					{isPending ? "Working..." : confirmLabel}
				</Button>
			</DialogFooter>
		</form>
	)
}
