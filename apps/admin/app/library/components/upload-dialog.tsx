"use client"

import { useRouter } from "next/navigation"
import { useRef, useState } from "react"
import { useDropzone } from "react-dropzone"

import { CheckCircle2, CircleAlert, Loader2, Upload } from "lucide-react"

import { isLibraryFileType } from "@repo/domain/functions"
import {
	LIBRARY_MAX_FILE_BYTES,
	type LibraryFolderNode,
	type LibraryUploadConflict,
	type LibraryUploadConflictChoice,
} from "@repo/domain/types"

import { Button } from "@/components/shadcn/button"
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/shadcn/dialog"
import { Field, FieldLabel } from "@/components/shadcn/field"
import { cn } from "@/lib/utils"

import { formatSize } from "../library-utils"
import { FolderSelect } from "./folder-select"

type Status = "pending" | "uploading" | "done" | "error" | "conflict"

interface Item {
	key: number
	file: File
	status: Status
	message?: string
}

/** Where uploads go: files into a folder (null is the root), or a new version of one file. */
export type UploadTarget =
	| { type: "folder"; folderId: number | null; folders: LibraryFolderNode[] }
	| { type: "version"; fileId: number; fileName: string }

interface UploadDialogProps {
	open: boolean
	onOpenChange: (open: boolean) => void
	target: UploadTarget
}

/** Why the library would refuse this file, checked before it is sent. */
function rejection(file: File): string | null {
	if (!isLibraryFileType(file.name)) return "This type of file isn't allowed"
	if (file.size > LIBRARY_MAX_FILE_BYTES) return "Larger than 50 MB"
	return null
}

function errorMessage(body: unknown, status: number): string {
	const b = body as { message?: string | string[]; error?: string } | null
	const message = Array.isArray(b?.message) ? b.message.join(", ") : (b?.message ?? b?.error)
	if (message) return message
	return status === 413 ? "Larger than 50 MB" : `Upload failed (${status})`
}

/**
 * Uploads files one request at a time, each with its own status. A name already in
 * the folder asks whether to add a new version or keep both.
 */
export function UploadDialog({ open, onOpenChange, target }: UploadDialogProps) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-h-[90vh] overflow-y-auto">
				{open && <UploadForm target={target} onClose={() => onOpenChange(false)} />}
			</DialogContent>
		</Dialog>
	)
}

function UploadForm({ target, onClose }: { target: UploadTarget; onClose: () => void }) {
	const router = useRouter()
	const [items, setItems] = useState<Item[]>([])
	const [folderId, setFolderId] = useState(target.type === "folder" ? target.folderId : null)
	const nextKey = useRef(0)

	const update = (key: number, change: Partial<Item>) =>
		setItems((current) => current.map((i) => (i.key === key ? { ...i, ...change } : i)))

	const send = async (item: Item, onConflict?: LibraryUploadConflictChoice) => {
		update(item.key, { status: "uploading", message: undefined })
		const body = new FormData()
		body.set("file", item.file)
		if (onConflict) body.set("onConflict", onConflict)
		const url =
			target.type === "version"
				? `/api/library/files/${target.fileId}/versions`
				: `/api/library/folders/${folderId ?? "root"}/files`
		try {
			const res = await fetch(url, { method: "POST", body })
			const json: unknown = await res.json().catch(() => null)
			if (res.ok) {
				update(item.key, { status: "done" })
				router.refresh()
			} else if (res.status === 409 && (json as LibraryUploadConflict | null)?.conflict) {
				update(item.key, { status: "conflict", message: (json as LibraryUploadConflict).message })
			} else {
				update(item.key, { status: "error", message: errorMessage(json, res.status) })
			}
		} catch {
			update(item.key, { status: "error", message: "Upload failed. Check your connection." })
		}
	}

	const uploadPending = async () => {
		// One file at a time; a conflict waits for its choice while the rest continue.
		for (const item of items.filter((i) => i.status === "pending")) await send(item)
	}

	const { getRootProps, getInputProps, isDragActive } = useDropzone({
		multiple: target.type === "folder",
		onDrop: (files) => {
			const added = files.map((file): Item => {
				const reason = rejection(file)
				return {
					key: nextKey.current++,
					file,
					status: reason ? "error" : "pending",
					message: reason ?? undefined,
				}
			})
			setItems((current) => (target.type === "version" ? added : [...current, ...added]))
		},
	})

	const busy = items.some((i) => i.status === "uploading")
	const hasPending = items.some((i) => i.status === "pending")

	return (
		<div className="space-y-4">
			<DialogHeader>
				<DialogTitle>
					{target.type === "version" ? `Upload a new version of ${target.fileName}` : "Upload"}
				</DialogTitle>
				<DialogDescription>
					PDF, Word, Excel, PowerPoint, images, text, CSV, or markdown, up to 50 MB each.
				</DialogDescription>
			</DialogHeader>

			{target.type === "folder" && (
				<Field>
					<FieldLabel htmlFor="upload-folder">Folder</FieldLabel>
					<FolderSelect
						id="upload-folder"
						folders={target.folders}
						options={[null, ...target.folders.map((f) => f.id)]}
						value={folderId}
						onChange={setFolderId}
						disabled={busy}
					/>
				</Field>
			)}

			<div
				{...getRootProps({
					className: cn(
						"flex min-h-28 cursor-pointer flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed p-4 text-center text-sm text-muted-foreground",
						isDragActive && "border-primary bg-accent",
					),
				})}
			>
				<input {...getInputProps({ "aria-label": "Choose files" })} />
				<Upload className="size-6" aria-hidden />
				<p>Drop files here, or tap to choose</p>
			</div>

			{items.length > 0 && (
				<ul className="divide-y rounded-md border text-sm" aria-label="Files to upload">
					{items.map((item) => (
						<li key={item.key} className="space-y-2 px-3 py-2">
							<div className="flex items-center gap-2">
								<StatusIcon status={item.status} />
								<span className="min-w-0 flex-1 truncate">{item.file.name}</span>
								<span className="text-xs text-muted-foreground">{formatSize(item.file.size)}</span>
							</div>
							{item.message && (
								<p
									className={cn(
										"text-xs",
										item.status === "error" ? "text-destructive" : "text-muted-foreground",
									)}
								>
									{item.message}
								</p>
							)}
							{item.status === "conflict" && (
								<div className="flex flex-wrap gap-2">
									<Button size="sm" variant="outline" onClick={() => void send(item, "version")}>
										Add as new version
									</Button>
									<Button size="sm" variant="outline" onClick={() => void send(item, "keep-both")}>
										Keep both
									</Button>
								</div>
							)}
						</li>
					))}
				</ul>
			)}

			<DialogFooter>
				<Button variant="outline" onClick={onClose} disabled={busy}>
					Close
				</Button>
				<Button onClick={() => void uploadPending()} disabled={busy || !hasPending}>
					{busy ? "Uploading..." : "Upload"}
				</Button>
			</DialogFooter>
		</div>
	)
}

function StatusIcon({ status }: { status: Status }) {
	switch (status) {
		case "uploading":
			return <Loader2 className="size-4 animate-spin" aria-label="Uploading" />
		case "done":
			return <CheckCircle2 className="size-4 text-primary" aria-label="Done" />
		case "error":
			return <CircleAlert className="size-4 text-destructive" aria-label="Error" />
		case "conflict":
			return <CircleAlert className="size-4" aria-label="Name already used" />
		default:
			return <span className="size-4 rounded-full border" aria-label="Pending" />
	}
}
