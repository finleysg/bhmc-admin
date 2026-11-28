import Link from "next/link"

import { Folder, FolderOpen, Library, Lock } from "lucide-react"

import type { LibraryFolderNode } from "@repo/domain/types"

import { cn } from "@/lib/utils"

interface FolderTreeProps {
	folders: LibraryFolderNode[]
	/** The open folder; null for the root, undefined when none is open. */
	currentId?: number | null
}

/** The visible folder tree, with a lock on restricted folders. */
export function FolderTree({ folders, currentId }: FolderTreeProps) {
	const children = (parentId: number | null) =>
		folders.filter((f) => f.parentId === parentId).sort((a, b) => a.name.localeCompare(b.name))

	const branch = (parentId: number | null) => {
		const nodes = children(parentId)
		if (nodes.length === 0) return null
		return (
			<ul className={cn(parentId !== null && "ml-4 border-l pl-2")}>
				{nodes.map((node) => {
					const isCurrent = node.id === currentId
					const Icon = isCurrent ? FolderOpen : Folder
					return (
						<li key={node.id}>
							<Link
								href={`/library?folder=${node.id}`}
								aria-current={isCurrent ? "page" : undefined}
								className={cn(
									"flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent",
									isCurrent && "bg-accent font-semibold",
								)}
							>
								<Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
								<span className="truncate">{node.name}</span>
								{node.restricted && (
									<Lock className="ml-auto size-3.5 shrink-0" aria-label="Restricted" />
								)}
							</Link>
							{branch(node.id)}
						</li>
					)
				})}
			</ul>
		)
	}

	return (
		<nav aria-label="Folders" className="space-y-1">
			<Link
				href="/library"
				aria-current={currentId === null ? "page" : undefined}
				className={cn(
					"flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent",
					currentId === null && "bg-accent font-semibold",
				)}
			>
				<Library className="size-4 text-muted-foreground" aria-hidden />
				Library
			</Link>
			{branch(null)}
		</nav>
	)
}
