"use client"

import { useState } from "react"

import { ADMIN_ROLE_GROUPS, LIBRARY_RESTRICTABLE_ROLES, type AdminRole } from "@repo/domain/types"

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

import { useFormAction } from "@/components/forms/use-form-action"

interface AccessDialogProps {
	open: boolean
	onOpenChange: (open: boolean) => void
	folderName: string
	restricted: boolean
	/** The roles the folder is restricted to now. */
	roles: AdminRole[]
	action: (prev: FormState, formData: FormData) => Promise<FormState>
}

/** Limits a folder (and everything below it) to board members holding chosen roles. */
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
	roles,
	action,
	onDone,
}: Omit<AccessDialogProps, "open" | "onOpenChange"> & { onDone: () => void }) {
	const [restricted, setRestricted] = useState(initiallyRestricted)
	const { error, isPending, onSubmit } = useFormAction(action, onDone)

	return (
		<form onSubmit={onSubmit} className="space-y-4">
			<DialogHeader>
				<DialogTitle>Restrict access to {folderName}</DialogTitle>
				<DialogDescription>
					A restricted folder, and everything in it, is hidden from board members who don't hold one
					of its roles.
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
				<FieldLabel htmlFor="access-restricted">Only board members with chosen roles</FieldLabel>
			</Field>
			{restricted && (
				<FieldSet disabled={isPending}>
					<FieldLegend variant="label">Who can see it</FieldLegend>
					<Field orientation="horizontal">
						{/* Read-only: always ticked, never submitted. */}
						<Checkbox id="access-role-document-admin" checked aria-readonly />
						<FieldContent>
							<FieldLabel htmlFor="access-role-document-admin">
								{ADMIN_ROLE_GROUPS["document-admin"]}
							</FieldLabel>
							<FieldDescription>Always has access</FieldDescription>
						</FieldContent>
					</Field>
					{LIBRARY_RESTRICTABLE_ROLES.map((role) => {
						const id = `access-role-${role}`
						return (
							<Field key={role} orientation="horizontal">
								<Checkbox id={id} name="roles" value={role} defaultChecked={roles.includes(role)} />
								<FieldLabel htmlFor={id}>{ADMIN_ROLE_GROUPS[role]}</FieldLabel>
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
