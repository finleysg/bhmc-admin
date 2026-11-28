"use client"

import Form from "next/form"
import Link from "next/link"
import { useState } from "react"

import { EllipsisVertical, FolderPlus, Search, Trash2, Upload } from "lucide-react"

import type {
	LibraryFolderContents,
	LibraryFolderNode,
	LibraryMember,
	LibraryTagView,
} from "@repo/domain/types"

import { Button } from "@/components/shadcn/button"
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/shadcn/dropdown-menu"
import { Input } from "@/components/shadcn/input"

import { createFolder, deleteFolder, moveFolder, renameFolder, setFolderAccess } from "../actions"
import { AccessDialog } from "./access-dialog"
import { ConfirmDialog } from "./confirm-dialog"
import { MoveDialog } from "./move-dialog"
import { NameDialog } from "./name-dialog"
import { TagFilter } from "./tag-filter"
import { UploadDialog } from "./upload-dialog"

interface LibraryToolbarProps {
	folders: LibraryFolderNode[]
	isDocumentAdmin: boolean
	/** The open folder (null at the root, or in the tag view). */
	folder: LibraryFolderContents["folder"]
	tags: LibraryTagView[]
	currentTag?: string
	query?: string
	/** Board members, for Restrict access (document admins only). */
	members: LibraryMember[]
}

type Dialog = "upload" | "new-folder" | "rename" | "move" | "access" | "delete" | null

export function LibraryToolbar({
	folders,
	isDocumentAdmin,
	folder,
	tags,
	currentTag,
	query,
	members,
}: LibraryToolbarProps) {
	const [dialog, setDialog] = useState<Dialog>(null)
	const openChange = (which: Dialog) => (open: boolean) => setDialog(open ? which : null)
	const folderId = folder?.id ?? null

	return (
		<div className="flex flex-wrap items-center gap-2">
			<Form
				action={currentTag ? "/library" : "/library/search"}
				className="relative min-w-48 flex-1"
			>
				{currentTag && <input type="hidden" name="tag" value={currentTag} />}
				<Search
					className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
					aria-hidden
				/>
				<Input
					type="search"
					name="q"
					defaultValue={query}
					placeholder={currentTag ? `Search “${currentTag}” files` : "Search documents"}
					aria-label="Search documents"
					className="pl-9"
				/>
			</Form>
			<TagFilter tags={tags} current={currentTag} query={query} />
			<Button onClick={() => setDialog("upload")}>
				<Upload /> Upload
			</Button>
			{isDocumentAdmin && (
				<>
					<Button variant="outline" onClick={() => setDialog("new-folder")}>
						<FolderPlus /> New folder
					</Button>
					{folder && (
						<DropdownMenu>
							<DropdownMenuTrigger asChild>
								<Button variant="outline" size="icon" aria-label="Folder actions">
									<EllipsisVertical />
								</Button>
							</DropdownMenuTrigger>
							<DropdownMenuContent align="end">
								<DropdownMenuItem onSelect={() => setDialog("rename")}>Rename</DropdownMenuItem>
								<DropdownMenuItem onSelect={() => setDialog("move")}>Move</DropdownMenuItem>
								<DropdownMenuItem onSelect={() => setDialog("access")}>
									Restrict access
								</DropdownMenuItem>
								<DropdownMenuItem variant="destructive" onSelect={() => setDialog("delete")}>
									Delete
								</DropdownMenuItem>
							</DropdownMenuContent>
						</DropdownMenu>
					)}
					<Button variant="ghost" asChild>
						<Link href="/library/tags">Manage tags</Link>
					</Button>
					<Button variant="ghost" asChild>
						<Link href="/library/trash">
							<Trash2 /> Trash
						</Link>
					</Button>
				</>
			)}

			<UploadDialog
				open={dialog === "upload"}
				onOpenChange={openChange("upload")}
				target={{ type: "folder", folderId, folders }}
			/>
			{isDocumentAdmin && (
				<NameDialog
					open={dialog === "new-folder"}
					onOpenChange={openChange("new-folder")}
					title={folder ? `New folder in ${folder.name}` : "New folder"}
					submitLabel="Create"
					action={(prev, formData) => createFolder(folderId, prev, formData)}
				/>
			)}
			{isDocumentAdmin && folder && (
				<>
					<NameDialog
						open={dialog === "rename"}
						onOpenChange={openChange("rename")}
						title={`Rename ${folder.name}`}
						submitLabel="Rename"
						defaultValue={folder.name}
						action={(prev, formData) => renameFolder(folder.id, prev, formData)}
					/>
					<MoveDialog
						open={dialog === "move"}
						onOpenChange={openChange("move")}
						item={{ type: "folder", id: folder.id, parentId: folder.parentId }}
						name={folder.name}
						folders={folders}
						action={(prev, formData) => moveFolder(folder.id, prev, formData)}
					/>
					<AccessDialog
						open={dialog === "access"}
						onOpenChange={openChange("access")}
						folderName={folder.name}
						restricted={folder.restricted}
						memberIds={folder.memberIds ?? []}
						members={members}
						action={(prev, formData) => setFolderAccess(folder.id, prev, formData)}
					/>
					<ConfirmDialog
						open={dialog === "delete"}
						onOpenChange={openChange("delete")}
						title={`Delete ${folder.name}?`}
						description="The folder and everything in it go to Trash. A document admin can restore them."
						confirmLabel="Move to Trash"
						action={() => deleteFolder(folder.id, folder.parentId)}
					/>
				</>
			)}
		</div>
	)
}
