import Link from "next/link"
import { redirect } from "next/navigation"

import type { LibraryTagView, LibraryTree } from "@repo/domain/types"

import { apiGet } from "@/lib/server-api"

import { tagHref } from "../components/tag-chips"
import { TagActions } from "./tag-actions"

/** Document admins tidy the tag list: rename, merge, and delete. */
export default async function LibraryTagsPage() {
	const tree = await apiGet<LibraryTree>("/library/folders")
	if (!tree.isDocumentAdmin) redirect("/library")
	const tags = await apiGet<LibraryTagView[]>("/library/tags")

	return (
		<div className="mx-auto max-w-3xl space-y-6 md:py-8">
			<div className="space-y-1">
				<h2 className="font-heading text-2xl font-bold">Manage tags</h2>
				<p className="text-muted-foreground">
					Merging moves a tag&apos;s files to another tag. Deleting a tag removes it from its files.
				</p>
			</div>
			{tags.length === 0 ? (
				<p className="py-8 text-center text-muted-foreground">No tags yet.</p>
			) : (
				<ul className="divide-y rounded-md border">
					{tags.map((tag) => (
						<li key={tag.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
							<Link href={tagHref(tag.name)} className="font-medium text-primary hover:underline">
								{tag.name}
							</Link>
							<span className="flex-1 text-sm text-muted-foreground">
								{tag.fileCount === 1 ? "1 file" : `${tag.fileCount} files`}
							</span>
							<TagActions tag={tag} tags={tags} />
						</li>
					))}
				</ul>
			)}
		</div>
	)
}
