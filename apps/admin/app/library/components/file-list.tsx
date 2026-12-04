import Link from "next/link"

import { Folder, Lock } from "lucide-react"

import type { LibraryFileItem, LibraryFolderNode, LibraryPathItem } from "@repo/domain/types"

import { Checkbox } from "@/components/shadcn/checkbox"
import { cn } from "@/lib/utils"

import { formatSize, formatWhen } from "../library-utils"
import { FileIcon } from "./file-icon"
import { PublicBadge } from "./public-badge"

interface FileListProps {
	folders?: LibraryFolderNode[]
	/** Files, each with its folder path when the list spans folders (tag view). */
	files: { file: LibraryFileItem; path?: LibraryPathItem[] }[]
	/** Checkboxes on the files; `shiftKey` selects a range from the last one clicked. */
	selection?: {
		selected: ReadonlySet<number>
		onToggle: (fileId: number, shiftKey: boolean) => void
	}
}

/** Subfolders first, then files: name, type, last update, size, and versions. */
export function FileList({ folders = [], files, selection }: FileListProps) {
	return (
		<ul className="divide-y rounded-md border">
			{folders.map((folder) => (
				<li key={`folder-${folder.id}`}>
					<Link
						href={`/library?folder=${folder.id}`}
						className="flex min-h-12 items-center gap-3 px-3 py-2 hover:bg-accent"
					>
						<Folder className="size-5 shrink-0 text-muted-foreground" aria-hidden />
						<span className="font-medium">{folder.name}</span>
						{folder.restricted && <Lock className="size-3.5" aria-label="Restricted" />}
					</Link>
				</li>
			))}
			{files.map(({ file, path }) => (
				<li
					key={`file-${file.id}`}
					className="flex flex-col gap-1 px-3 py-2 md:flex-row md:items-center md:gap-4"
				>
					<div className="flex min-w-0 flex-1 items-start gap-3">
						{selection && (
							<Checkbox
								checked={selection.selected.has(file.id)}
								onClick={(e) => {
									e.preventDefault()
									selection.onToggle(file.id, e.shiftKey)
								}}
								aria-label={`Select ${file.name}`}
								className="mt-1.5 size-5"
							/>
						)}
						<FileIcon contentType={file.contentType} className="mt-1" />
						<div className="min-w-0 space-y-1">
							<div className="flex flex-wrap items-center gap-2">
								<Link
									href={`/library/files/${file.id}`}
									className="block py-1 font-medium break-words text-primary hover:underline"
								>
									{file.name}
								</Link>
								{file.published && <PublicBadge published={file.published} />}
							</div>
							{path && (
								<p className="text-xs text-muted-foreground">
									{path.length === 0 ? "Library" : path.map((p) => p.name).join(" / ")}
								</p>
							)}
						</div>
					</div>
					<p
						className={cn(
							"text-xs text-muted-foreground md:pl-0 md:text-right",
							selection ? "pl-16" : "pl-8",
						)}
					>
						Updated {formatWhen(file.updatedAt)} by {file.updatedBy}
						<br />
						{formatSize(file.size)} ·{" "}
						{file.versionCount === 1 ? "1 version" : `${file.versionCount} versions`}
					</p>
				</li>
			))}
		</ul>
	)
}
