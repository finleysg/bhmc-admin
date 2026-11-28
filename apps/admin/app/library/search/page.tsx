import Link from "next/link"

import type { LibrarySearchResult, LibraryTagView, LibraryTree } from "@repo/domain/types"

import { apiGet } from "@/lib/server-api"

import { FileIcon } from "../components/file-icon"
import { LibraryToolbar } from "../components/library-toolbar"
import { TagChips } from "../components/tag-chips"

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** The snippet with each query word marked. */
function Highlighted({ text, query }: { text: string; query: string }) {
	const words = query.split(/\s+/).filter(Boolean).map(escape)
	if (words.length === 0) return <>{text}</>
	const pattern = new RegExp(`(${words.join("|")})`, "gi")
	return (
		<>
			{text.split(pattern).map((part, i) =>
				i % 2 === 1 ? (
					<mark key={i} className="rounded-sm bg-accent-cta/30 px-0.5 text-foreground">
						{part}
					</mark>
				) : (
					part
				),
			)}
		</>
	)
}

export default async function LibrarySearchPage({
	searchParams,
}: {
	searchParams: Promise<{ q?: string }>
}) {
	const { q = "" } = await searchParams
	const query = q.trim()
	const [tree, tags, results] = await Promise.all([
		apiGet<LibraryTree>("/library/folders"),
		apiGet<LibraryTagView[]>("/library/tags"),
		query
			? apiGet<LibrarySearchResult[]>(`/library/search?${new URLSearchParams({ q: query })}`)
			: Promise.resolve(null),
	])

	return (
		<div className="mx-auto max-w-4xl space-y-4 md:py-8">
			<LibraryToolbar
				folders={tree.folders}
				isDocumentAdmin={tree.isDocumentAdmin}
				folder={null}
				tags={tags}
				query={query}
				members={[]}
			/>
			{results === null ? (
				<p className="py-8 text-center text-muted-foreground">Enter words to search for.</p>
			) : results.length === 0 ? (
				<p className="py-8 text-center text-muted-foreground">No documents match “{query}”.</p>
			) : (
				<ul className="divide-y rounded-md border" aria-label="Search results">
					{results.map(({ file, path, snippet }) => (
						<li key={file.id} className="flex gap-3 px-3 py-3">
							<FileIcon contentType={file.contentType} className="mt-1" />
							<div className="min-w-0 space-y-1">
								<Link
									href={`/library/files/${file.id}`}
									className="block font-medium break-words text-primary hover:underline"
								>
									<Highlighted text={file.name} query={query} />
								</Link>
								<p className="text-xs text-muted-foreground">
									{path.length === 0 ? "Library" : path.map((p) => p.name).join(" / ")}
								</p>
								{snippet && (
									<p className="text-sm text-muted-foreground">
										…<Highlighted text={snippet} query={query} />…
									</p>
								)}
								<TagChips tags={file.tags} />
							</div>
						</li>
					))}
				</ul>
			)}
		</div>
	)
}
