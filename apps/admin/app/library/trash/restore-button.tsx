"use client"

import { useState } from "react"

import type { LibraryFolderNode, LibraryTrashItem } from "@repo/domain/types"

import { Button } from "@/components/shadcn/button"
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/shadcn/dialog"
import { Field, FieldError, FieldLabel } from "@/components/shadcn/field"

import { restoreTrashItem } from "../actions"
import { FolderSelect } from "../components/folder-select"
import { useFormAction } from "@/components/forms/use-form-action"

/**
 * Restores an item. When its folder is itself still in Trash, asks where it should go
 * (the root unless another folder is chosen).
 */
export function RestoreButton({
	item,
	folders,
}: {
	item: LibraryTrashItem
	folders: LibraryFolderNode[]
}) {
	const [open, setOpen] = useState(false)
	const restore = (prev: Parameters<typeof restoreTrashItem>[2], formData: FormData) =>
		restoreTrashItem(item.type, item.id, prev, formData)

	if (!item.parentInTrash) return <DirectRestore action={restore} />
	return (
		<>
			<Button size="sm" variant="outline" onClick={() => setOpen(true)}>
				Restore
			</Button>
			<Dialog open={open} onOpenChange={setOpen}>
				<DialogContent>
					{open && (
						<ChooseFolderForm
							item={item}
							folders={folders}
							action={restore}
							onDone={() => setOpen(false)}
						/>
					)}
				</DialogContent>
			</Dialog>
		</>
	)
}

type Action = Parameters<typeof useFormAction>[0]

function DirectRestore({ action }: { action: Action }) {
	const { error, isPending, onSubmit } = useFormAction(action)
	return (
		<form onSubmit={onSubmit} className="flex items-center gap-2">
			{error && <span className="text-sm text-destructive">{error}</span>}
			<Button type="submit" size="sm" variant="outline" disabled={isPending}>
				{isPending ? "Restoring..." : "Restore"}
			</Button>
		</form>
	)
}

function ChooseFolderForm({
	item,
	folders,
	action,
	onDone,
}: {
	item: LibraryTrashItem
	folders: LibraryFolderNode[]
	action: Action
	onDone: () => void
}) {
	const [folderId, setFolderId] = useState<number | null>(null)
	const { error, isPending, onSubmit } = useFormAction(action, onDone)
	return (
		<form onSubmit={onSubmit} className="space-y-4">
			<DialogHeader>
				<DialogTitle>Restore {item.name}</DialogTitle>
				<DialogDescription>
					Its folder is still in Trash. Choose where it goes; the top level is the default.
				</DialogDescription>
			</DialogHeader>
			<Field data-invalid={!!error}>
				<FieldLabel htmlFor="restore-folder">Restore to</FieldLabel>
				<FolderSelect
					id="restore-folder"
					folders={folders}
					options={[null, ...folders.map((f) => f.id)]}
					value={folderId}
					onChange={setFolderId}
					disabled={isPending}
				/>
				<FieldError>{error}</FieldError>
			</Field>
			<DialogFooter>
				<Button type="submit" disabled={isPending}>
					{isPending ? "Restoring..." : "Restore"}
				</Button>
			</DialogFooter>
		</form>
	)
}
