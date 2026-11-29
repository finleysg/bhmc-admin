"use client"

import { useState } from "react"

import Link from "next/link"

import { ChevronRight, Folder, FolderOpen, Library, Lock } from "lucide-react"

import type { LibraryFolderNode } from "@repo/domain/types"

import { cn } from "@/lib/utils"

interface FolderTreeProps {
	folders: LibraryFolderNode[]
	/** The open folder; null for the root, undefined when none is open. */
	currentId?: number | null
}

/** The ids of a folder's ancestors, so the open folder is never hidden in a collapsed branch. */
function ancestorIds(folders: LibraryFolderNode[], id: number | null | undefined): number[] {
	const ids: number[] = []
	let parentId = folders.find((f) => f.id === id)?.parentId ?? null
	while (parentId !== null) {
		ids.push(parentId)
		parentId = folders.find((f) => f.id === parentId)?.parentId ?? null
	}
	return ids
}

/** The visible folder tree, collapsed except for the path to the open folder, with a lock on restricted folders. */
export function FolderTree({ folders, currentId }: FolderTreeProps) {
	const [expanded, setExpanded] = useState(() => new Set(ancestorIds(folders, currentId)))
	const [shownFor, setShownFor] = useState(currentId)
	if (shownFor !== currentId) {
		setShownFor(currentId)
		setExpanded((prev) => new Set([...prev, ...ancestorIds(folders, currentId)]))
	}

	const toggle = (id: number) =>
		setExpanded((prev) => {
			const next = new Set(prev)
			if (!next.delete(id)) next.add(id)
			return next
		})

	const children = (parentId: number | null) =>
		folders.filter((f) => f.parentId === parentId).sort((a, b) => a.name.localeCompare(b.name))

	const branch = (parentId: number | null) => {
		const nodes = children(parentId)
		if (nodes.length === 0) return null
		return (
			<ul className={cn(parentId !== null && "ml-4 border-l pl-2")}>
				{nodes.map((node) => {
					const isCurrent = node.id === currentId
					const hasChildren = folders.some((f) => f.parentId === node.id)
					const isExpanded = expanded.has(node.id)
					const Icon = isCurrent ? FolderOpen : Folder
					return (
						<li key={node.id}>
							<div className="flex items-center">
								{hasChildren ? (
									<button
										type="button"
										onClick={() => toggle(node.id)}
										aria-expanded={isExpanded}
										aria-label={`${isExpanded ? "Collapse" : "Expand"} ${node.name}`}
										className="rounded-md p-1 text-muted-foreground hover:bg-accent"
									>
										<ChevronRight
											className={cn("size-4 transition-transform", isExpanded && "rotate-90")}
											aria-hidden
										/>
									</button>
								) : (
									<span className="w-6 shrink-0" aria-hidden />
								)}
								<Link
									href={`/library?folder=${node.id}`}
									aria-current={isCurrent ? "page" : undefined}
									className={cn(
										"flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent",
										isCurrent && "bg-accent font-semibold",
									)}
								>
									<Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
									<span className="truncate">{node.name}</span>
									{node.restricted && (
										<Lock className="ml-auto size-3.5 shrink-0" aria-label="Restricted" />
									)}
								</Link>
							</div>
							{isExpanded && branch(node.id)}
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
