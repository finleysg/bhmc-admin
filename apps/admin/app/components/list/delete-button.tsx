"use client"

import { useState } from "react"

import { ConfirmDialog } from "@/components/forms/confirm-dialog"
import { Button } from "@/components/shadcn/button"
import type { FormState } from "@/lib/form-state"

interface DeleteButtonProps {
	label?: string
	title: string
	description: string
	/** Deletes the record; on success it redirects to the list. */
	action: () => Promise<FormState>
	disabled?: boolean
}

/**
 * A detail page's delete button, confirmed in a dialog. Keep it outside the page's form:
 * React bubbles the dialog's submit through its portal to an enclosing form.
 */
export function DeleteButton({
	label = "Delete",
	title,
	description,
	action,
	disabled,
}: DeleteButtonProps) {
	const [open, setOpen] = useState(false)
	return (
		<>
			<Button variant="outline" onClick={() => setOpen(true)} disabled={disabled}>
				{label}
			</Button>
			<ConfirmDialog
				open={open}
				onOpenChange={setOpen}
				title={title}
				description={description}
				confirmLabel={label}
				action={action}
			/>
		</>
	)
}
