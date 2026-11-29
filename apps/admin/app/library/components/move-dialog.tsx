"use client"

import { useState } from "react"

import type { LibraryFolderNode } from "@repo/domain/types"

import { Alert, AlertDescription } from "@/components/shadcn/alert"
import { Button } from "@/components/shadcn/button"
import {
	Dialog,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/shadcn/dialog"
import { Field, FieldError, FieldLabel } from "@/components/shadcn/field"
import type { FormState } from "@/lib/form-state"

import { folderMoveTargets, widensAccess } from "../library-utils"
import { FolderSelect } from "./folder-select"
import { useFormAction } from "@/components/forms/use-form-action"

interface MoveDialogProps {
	open: boolean
	onOpenChange: (open: boolean) => void
	/** What moves: a folder keeps its own restriction, so only its parent matters. */
	item:
		| { type: "folder"; id: number; parentId: number | null }
		| { type: "file"; folderId: number | null }
		/** Several files, from the folders they are in now. */
		| { type: "files"; folderIds: (number | null)[] }
	name: string
	folders: LibraryFolderNode[]
	action: (prev: FormState, formData: FormData) => Promise<FormState>
}

/** Moves a file, folder, or several files, warning when the move may show them to more people. */
export function MoveDialog({ open, onOpenChange, ...props }: MoveDialogProps) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent>
				{open && <MoveForm {...props} onDone={() => onOpenChange(false)} />}
			</DialogContent>
		</Dialog>
	)
}

function MoveForm({
	item,
	name,
	folders,
	action,
	onDone,
}: Omit<MoveDialogProps, "open" | "onOpenChange"> & { onDone: () => void }) {
	const froms =
		item.type === "folder"
			? [item.parentId]
			: item.type === "file"
				? [item.folderId]
				: item.folderIds
	const [to, setTo] = useState<number | null>(froms[0] ?? null)
	const { error, isPending, onSubmit } = useFormAction(action, onDone)
	const options =
		item.type === "folder"
			? folderMoveTargets(folders, item.id)
			: [null, ...folders.map((f) => f.id)]

	return (
		<form onSubmit={onSubmit} className="space-y-4">
			<DialogHeader>
				<DialogTitle>Move {name}</DialogTitle>
			</DialogHeader>
			<Field data-invalid={!!error}>
				<FieldLabel htmlFor="move-target">Move to</FieldLabel>
				<FolderSelect
					id="move-target"
					folders={folders}
					options={options}
					value={to}
					onChange={setTo}
					disabled={isPending}
				/>
				<FieldError>{error}</FieldError>
			</Field>
			{froms.some((from) => widensAccess(folders, from, to)) && (
				<Alert>
					<AlertDescription>
						The destination is not restricted the same way, so more board members may see this after
						the move.
					</AlertDescription>
				</Alert>
			)}
			<DialogFooter>
				<Button type="submit" disabled={isPending || froms.every((from) => from === to)}>
					{isPending ? "Moving..." : "Move"}
				</Button>
			</DialogFooter>
		</form>
	)
}
