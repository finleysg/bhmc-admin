"use client"

import { useState } from "react"

import { Download, Upload } from "lucide-react"

import type { LibraryFileDetail, LibraryFolderNode } from "@repo/domain/types"

import { Button } from "@/components/shadcn/button"

import { deleteFile, moveFile, renameFile } from "../actions"
import { versionHref } from "../library-utils"
import { ConfirmDialog } from "@/components/forms/confirm-dialog"
import { MoveDialog } from "./move-dialog"
import { NameDialog } from "@/components/forms/name-dialog"
import { UploadDialog } from "./upload-dialog"

type Dialog = "version" | "rename" | "move" | "delete" | null

interface FileActionsProps {
	file: LibraryFileDetail
	folders: LibraryFolderNode[]
	isDocumentAdmin: boolean
}

/** Download and Upload new version for everyone; Rename, Move, and Delete for document admins. */
export function FileActions({ file, folders, isDocumentAdmin }: FileActionsProps) {
	const [dialog, setDialog] = useState<Dialog>(null)
	const openChange = (which: Dialog) => (open: boolean) => setDialog(open ? which : null)

	return (
		<div className="flex flex-wrap gap-2">
			<Button asChild>
				<a href={versionHref(file.id, file.version, "attachment")}>
					<Download /> Download
				</a>
			</Button>
			<Button variant="outline" onClick={() => setDialog("version")}>
				<Upload /> Upload new version
			</Button>
			{isDocumentAdmin && (
				<>
					<Button variant="outline" onClick={() => setDialog("rename")}>
						Rename
					</Button>
					<Button variant="outline" onClick={() => setDialog("move")}>
						Move
					</Button>
					<Button variant="outline" onClick={() => setDialog("delete")}>
						Delete
					</Button>
				</>
			)}

			<UploadDialog
				open={dialog === "version"}
				onOpenChange={openChange("version")}
				target={{ type: "version", fileId: file.id, fileName: file.name }}
			/>
			{isDocumentAdmin && (
				<>
					<NameDialog
						open={dialog === "rename"}
						onOpenChange={openChange("rename")}
						title={`Rename ${file.name}`}
						submitLabel="Rename"
						defaultValue={file.name}
						action={(prev, formData) => renameFile(file.id, prev, formData)}
					/>
					<MoveDialog
						open={dialog === "move"}
						onOpenChange={openChange("move")}
						item={{ type: "file", folderId: file.folderId }}
						name={file.name}
						folders={folders}
						action={(prev, formData) => moveFile(file.id, prev, formData)}
						published={file.published ? [file.name] : []}
					/>
					<ConfirmDialog
						open={dialog === "delete"}
						onOpenChange={openChange("delete")}
						title={`Delete ${file.name}?`}
						description="The file and its versions go to Trash. A document admin can restore it."
						confirmLabel="Move to Trash"
						action={() => deleteFile(file.id, file.folderId)}
					/>
				</>
			)}
		</div>
	)
}
