import { redirect } from "next/navigation"

import type { LibraryTrashItem, LibraryTree } from "@repo/domain/types"

import { apiGet } from "@/lib/server-api"

import { formatWhen } from "../library-utils"
import { RestoreButton } from "./restore-button"

/** Deleted files and folders, for document admins to restore. Nothing is purged. */
export default async function LibraryTrashPage() {
	const tree = await apiGet<LibraryTree>("/library/folders")
	if (!tree.isDocumentAdmin) redirect("/library")
	const items = await apiGet<LibraryTrashItem[]>("/library/trash")

	return (
		<div className="mx-auto max-w-4xl space-y-6 md:py-8">
			<div className="space-y-1">
				<h2 className="font-heading text-2xl font-bold">Trash</h2>
				<p className="text-muted-foreground">
					A deleted folder comes back with everything that was in it.
				</p>
			</div>
			{items.length === 0 ? (
				<p className="py-8 text-center text-muted-foreground">Trash is empty.</p>
			) : (
				<ul className="divide-y rounded-md border">
					{items.map((item) => (
						<li
							key={`${item.type}-${item.id}`}
							className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2"
						>
							<div className="min-w-0 flex-1">
								<p className="font-medium break-words">
									{item.name}
									{item.type === "folder" && (
										<span className="ml-2 text-xs text-muted-foreground">(folder)</span>
									)}
								</p>
								<p className="text-xs text-muted-foreground">
									From {item.location || "Library"} · deleted by {item.deletedBy},{" "}
									{formatWhen(item.deletedAt)}
								</p>
							</div>
							<RestoreButton item={item} folders={tree.folders} />
						</li>
					))}
				</ul>
			)}
		</div>
	)
}
