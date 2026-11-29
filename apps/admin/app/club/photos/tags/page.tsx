import type { TagUsage } from "@repo/domain/types"

import { apiGet } from "@/lib/server-api"

import { NewTagButton, TagRowActions } from "./tag-actions"

function uses(tag: TagUsage): string {
	const parts = [
		[tag.photos, "photo"],
		[tag.documents, "document"],
		[tag.events, "event"],
	] as const
	const used = parts.filter(([n]) => n > 0).map(([n, what]) => `${n} ${what}${n === 1 ? "" : "s"}`)
	return used.length ? used.join(", ") : "Unused"
}

/** Photo tags: add, rename, and delete the unused ones. */
export default async function PhotoTagsPage() {
	const tags = await apiGet<TagUsage[]>("/tags")

	return (
		<div className="mx-auto max-w-3xl space-y-6 md:py-8">
			<div className="flex flex-wrap items-end justify-between gap-2">
				<div className="space-y-1">
					<h2 className="font-heading text-2xl font-bold">Photo tags</h2>
					<p className="text-muted-foreground">
						Tags group photos in the gallery. An event&apos;s photo tag is set in its workspace.
						Only unused tags can be deleted.
					</p>
				</div>
				<NewTagButton />
			</div>
			{tags.length === 0 ? (
				<p className="py-8 text-center text-muted-foreground">No tags yet.</p>
			) : (
				<ul className="divide-y rounded-md border">
					{tags.map((tag) => (
						<li key={tag.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
							<span className="font-medium">{tag.name}</span>
							<span className="flex-1 text-sm text-muted-foreground">{uses(tag)}</span>
							<TagRowActions tag={tag} />
						</li>
					))}
				</ul>
			)}
		</div>
	)
}
