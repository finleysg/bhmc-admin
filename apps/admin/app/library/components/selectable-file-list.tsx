"use client"

import { useState } from "react"

import { FolderInput, Tag, Trash2, X } from "lucide-react"

import type {
	LibraryFileItem,
	LibraryFolderNode,
	LibraryPathItem,
	LibraryTagRef,
} from "@repo/domain/types"

import { Button } from "@/components/shadcn/button"
import { Checkbox } from "@/components/shadcn/checkbox"

import { deleteFiles, moveFiles } from "../actions"
import { BulkTagDialog } from "./bulk-tag-dialog"
import { ConfirmDialog } from "@/components/forms/confirm-dialog"
import { FileList } from "./file-list"
import { MoveDialog } from "./move-dialog"

type Dialog = "tag" | "move" | "delete" | null

interface SelectableFileListProps {
	/** Subfolders shown above the files (not selectable). */
	folders?: LibraryFolderNode[]
	files: { file: LibraryFileItem; path?: LibraryPathItem[] }[]
	/** Every visible folder, for the move dialog. */
	tree: LibraryFolderNode[]
	isDocumentAdmin: boolean
	allTags: LibraryTagRef[]
}

/**
 * The file list with checkboxes and, once files are selected, bulk Tag for everyone and
 * Move and Delete for document admins. Render it with a `key` per folder or tag view so
 * the selection clears on navigation.
 */
export function SelectableFileList({
	folders,
	files,
	tree,
	isDocumentAdmin,
	allTags,
}: SelectableFileListProps) {
	const [picked, setPicked] = useState<ReadonlySet<number>>(new Set())
	const [anchor, setAnchor] = useState<number | null>(null)
	const [dialog, setDialog] = useState<Dialog>(null)
	const openChange = (which: Dialog) => (open: boolean) => setDialog(open ? which : null)

	// Files that left the list (moved or deleted) drop out of the selection.
	const order = files.map(({ file }) => file.id)
	const selectedFiles = files.filter(({ file }) => picked.has(file.id)).map(({ file }) => file)
	const selected = new Set(selectedFiles.map((f) => f.id))
	const fileIds = [...selected]
	const allSelected = files.length > 0 && selected.size === files.length

	const toggle = (fileId: number, shiftKey: boolean) => {
		const next = new Set(selected)
		const on = !selected.has(fileId)
		const from = anchor === null ? -1 : order.indexOf(anchor)
		const to = order.indexOf(fileId)
		const range =
			shiftKey && from !== -1 ? order.slice(Math.min(from, to), Math.max(from, to) + 1) : [fileId]
		for (const id of range) {
			if (on) next.add(id)
			else next.delete(id)
		}
		setPicked(next)
		setAnchor(fileId)
	}
	const clear = () => {
		setPicked(new Set())
		setAnchor(null)
	}

	const selectedTags = [
		...new Map(selectedFiles.flatMap((f) => f.tags).map((t) => [t.id, t])).values(),
	].sort((a, b) => a.name.localeCompare(b.name))
	const count = selected.size === 1 ? "1 file" : `${selected.size} files`

	return (
		<div className="space-y-2">
			{files.length > 0 && (
				<div className="flex min-h-10 flex-wrap items-center gap-2 rounded-md bg-muted/50 px-3 py-1.5">
					<Checkbox
						checked={allSelected ? true : selected.size > 0 ? "indeterminate" : false}
						onCheckedChange={() => (allSelected ? clear() : setPicked(new Set(order)))}
						aria-label={allSelected ? "Clear selection" : "Select all files"}
						className="size-5"
					/>
					{selected.size === 0 ? (
						<span className="text-sm text-muted-foreground">Select files</span>
					) : (
						<>
							<span className="text-sm font-medium" aria-live="polite">
								{count} selected
							</span>
							<div className="ml-auto flex flex-wrap gap-2">
								<Button size="sm" variant="outline" onClick={() => setDialog("tag")}>
									<Tag /> Tag
								</Button>
								{isDocumentAdmin && (
									<>
										<Button size="sm" variant="outline" onClick={() => setDialog("move")}>
											<FolderInput /> Move
										</Button>
										<Button size="sm" variant="outline" onClick={() => setDialog("delete")}>
											<Trash2 /> Delete
										</Button>
									</>
								)}
								<Button size="sm" variant="ghost" onClick={clear}>
									<X /> Clear
								</Button>
							</div>
						</>
					)}
				</div>
			)}

			<FileList folders={folders} files={files} selection={{ selected, onToggle: toggle }} />

			<BulkTagDialog
				open={dialog === "tag"}
				onOpenChange={openChange("tag")}
				fileIds={fileIds}
				selectedTags={selectedTags}
				allTags={allTags}
				onDone={clear}
			/>
			{isDocumentAdmin && (
				<>
					<MoveDialog
						open={dialog === "move"}
						onOpenChange={openChange("move")}
						item={{ type: "files", folderIds: selectedFiles.map((f) => f.folderId) }}
						name={count}
						folders={tree}
						action={(prev, formData) => moveFiles(fileIds, prev, formData)}
						published={selectedFiles.filter((f) => f.published).map((f) => f.name)}
					/>
					<ConfirmDialog
						open={dialog === "delete"}
						onOpenChange={openChange("delete")}
						title={`Delete ${count}?`}
						description="The files and their versions go to Trash. A document admin can restore each one."
						confirmLabel="Move to Trash"
						action={() => deleteFiles(fileIds)}
					/>
				</>
			)}
		</div>
	)
}
