"use client"

import { useState } from "react"

import type { LibraryTagView } from "@repo/domain/types"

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
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/shadcn/select"

import { deleteTag, mergeTag, renameTag } from "../actions"
import { ConfirmDialog } from "@/components/forms/confirm-dialog"
import { NameDialog } from "@/components/forms/name-dialog"
import { useFormAction } from "@/components/forms/use-form-action"

type Dialog = "rename" | "merge" | "delete" | null

export function TagActions({ tag, tags }: { tag: LibraryTagView; tags: LibraryTagView[] }) {
	const [dialog, setDialog] = useState<Dialog>(null)
	const openChange = (which: Dialog) => (open: boolean) => setDialog(open ? which : null)
	const others = tags.filter((t) => t.id !== tag.id)

	return (
		<div className="flex gap-2">
			<Button size="sm" variant="outline" onClick={() => setDialog("rename")}>
				Rename
			</Button>
			<Button
				size="sm"
				variant="outline"
				onClick={() => setDialog("merge")}
				disabled={others.length === 0}
			>
				Merge into…
			</Button>
			<Button size="sm" variant="outline" onClick={() => setDialog("delete")}>
				Delete
			</Button>

			<NameDialog
				open={dialog === "rename"}
				onOpenChange={openChange("rename")}
				title={`Rename ${tag.name}`}
				submitLabel="Rename"
				defaultValue={tag.name}
				action={(prev, formData) => renameTag(tag.id, prev, formData)}
			/>
			<Dialog open={dialog === "merge"} onOpenChange={openChange("merge")}>
				<DialogContent>
					{dialog === "merge" && (
						<MergeForm tag={tag} others={others} onDone={() => setDialog(null)} />
					)}
				</DialogContent>
			</Dialog>
			<ConfirmDialog
				open={dialog === "delete"}
				onOpenChange={openChange("delete")}
				title={`Delete ${tag.name}?`}
				description={`The tag is removed from its ${tag.fileCount === 1 ? "file" : `${tag.fileCount} files`}. The files stay.`}
				confirmLabel="Delete tag"
				action={() => deleteTag(tag.id)}
			/>
		</div>
	)
}

function MergeForm({
	tag,
	others,
	onDone,
}: {
	tag: LibraryTagView
	others: LibraryTagView[]
	onDone: () => void
}) {
	const { error, isPending, onSubmit } = useFormAction(
		(prev, formData) => mergeTag(tag.id, prev, formData),
		onDone,
	)
	return (
		<form onSubmit={onSubmit} className="space-y-4">
			<DialogHeader>
				<DialogTitle>Merge {tag.name}</DialogTitle>
				<DialogDescription>
					Its files get the tag you choose, and {tag.name} is deleted.
				</DialogDescription>
			</DialogHeader>
			<Field data-invalid={!!error}>
				<FieldLabel htmlFor="merge-into">Merge into</FieldLabel>
				<Select name="intoId" disabled={isPending}>
					<SelectTrigger id="merge-into" className="w-full" aria-invalid={!!error}>
						<SelectValue placeholder="Choose a tag" />
					</SelectTrigger>
					<SelectContent>
						{others.map((t) => (
							<SelectItem key={t.id} value={String(t.id)}>
								{t.name}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
				<FieldError>{error}</FieldError>
			</Field>
			<DialogFooter>
				<Button type="submit" disabled={isPending}>
					{isPending ? "Merging..." : "Merge"}
				</Button>
			</DialogFooter>
		</form>
	)
}
