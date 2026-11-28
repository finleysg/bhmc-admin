"use client"

import { useState } from "react"

import type { LibraryMember } from "@repo/domain/types"

import { Button } from "@/components/shadcn/button"
import { Checkbox } from "@/components/shadcn/checkbox"
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/shadcn/dialog"
import {
	Field,
	FieldContent,
	FieldDescription,
	FieldError,
	FieldLabel,
	FieldSet,
	FieldLegend,
} from "@/components/shadcn/field"
import type { FormState } from "@/lib/form-state"

import { useFormAction } from "./use-form-action"

interface AccessDialogProps {
	open: boolean
	onOpenChange: (open: boolean) => void
	folderName: string
	restricted: boolean
	memberIds: number[]
	members: LibraryMember[]
	action: (prev: FormState, formData: FormData) => Promise<FormState>
}

/** Limits a folder (and everything below it) to chosen board members. */
export function AccessDialog({ open, onOpenChange, ...props }: AccessDialogProps) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-h-[90vh] overflow-y-auto">
				{open && <AccessForm {...props} onDone={() => onOpenChange(false)} />}
			</DialogContent>
		</Dialog>
	)
}

function AccessForm({
	folderName,
	restricted: initiallyRestricted,
	memberIds,
	members,
	action,
	onDone,
}: Omit<AccessDialogProps, "open" | "onOpenChange"> & { onDone: () => void }) {
	const [restricted, setRestricted] = useState(initiallyRestricted)
	const { error, isPending, onSubmit } = useFormAction(action, onDone)
	const sorted = [...members].sort((a, b) => a.name.localeCompare(b.name))

	return (
		<form onSubmit={onSubmit} className="space-y-4">
			<DialogHeader>
				<DialogTitle>Restrict access to {folderName}</DialogTitle>
				<DialogDescription>
					A restricted folder, and everything in it, is hidden from board members not on its list.
				</DialogDescription>
			</DialogHeader>
			<Field orientation="horizontal">
				<Checkbox
					id="access-restricted"
					name="restricted"
					checked={restricted}
					onCheckedChange={(checked) => setRestricted(checked === true)}
					disabled={isPending}
				/>
				<FieldLabel htmlFor="access-restricted">Only chosen board members</FieldLabel>
			</Field>
			{restricted && (
				<FieldSet disabled={isPending}>
					<FieldLegend variant="label">Who can see it</FieldLegend>
					{sorted.map((member) => {
						const id = `access-member-${member.userId}`
						return (
							<Field key={member.userId} orientation="horizontal">
								<Checkbox
									id={id}
									name="userIds"
									value={String(member.userId)}
									defaultChecked={member.isDocumentAdmin || memberIds.includes(member.userId)}
									disabled={member.isDocumentAdmin}
								/>
								<FieldContent>
									<FieldLabel htmlFor={id}>{member.name}</FieldLabel>
									{member.isDocumentAdmin && (
										<FieldDescription>Document admin, always has access</FieldDescription>
									)}
								</FieldContent>
							</Field>
						)
					})}
				</FieldSet>
			)}
			<FieldError>{error}</FieldError>
			<DialogFooter>
				<Button type="submit" disabled={isPending}>
					{isPending ? "Saving..." : "Save"}
				</Button>
			</DialogFooter>
		</form>
	)
}
