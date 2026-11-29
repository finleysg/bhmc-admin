"use client"

import { useState } from "react"

import type { TagUsage } from "@repo/domain/types"

import { ConfirmDialog } from "@/components/forms/confirm-dialog"
import { NameDialog } from "@/components/forms/name-dialog"
import { Button } from "@/components/shadcn/button"

import { createTag, deleteTag, renameTag } from "./actions"

export function NewTagButton() {
	const [open, setOpen] = useState(false)
	return (
		<>
			<Button onClick={() => setOpen(true)}>New tag</Button>
			<NameDialog
				open={open}
				onOpenChange={setOpen}
				title="New tag"
				submitLabel="Add tag"
				action={createTag}
			/>
		</>
	)
}

export function TagRowActions({ tag }: { tag: TagUsage }) {
	const [dialog, setDialog] = useState<"rename" | "delete" | null>(null)
	const openChange = (which: "rename" | "delete") => (open: boolean) =>
		setDialog(open ? which : null)
	const unused = tag.photos + tag.documents + tag.events === 0

	return (
		<div className="flex gap-2">
			<Button size="sm" variant="outline" onClick={() => setDialog("rename")}>
				Rename
			</Button>
			<Button size="sm" variant="outline" onClick={() => setDialog("delete")} disabled={!unused}>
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
			<ConfirmDialog
				open={dialog === "delete"}
				onOpenChange={openChange("delete")}
				title={`Delete ${tag.name}?`}
				description="No photo, document, or event uses this tag."
				confirmLabel="Delete tag"
				action={() => deleteTag(tag.id)}
			/>
		</div>
	)
}
