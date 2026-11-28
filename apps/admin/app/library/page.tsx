import type {
	LibraryFolderContents,
	LibraryMember,
	LibrarySearchResult,
	LibraryTagView,
	LibraryTree,
} from "@repo/domain/types"

import { apiGet } from "@/lib/server-api"

import { FileList } from "./components/file-list"
import { FolderTree } from "./components/folder-tree"
import { LibraryBreadcrumb } from "./components/library-breadcrumb"
import { LibraryToolbar } from "./components/library-toolbar"

export default async function LibraryPage({
	searchParams,
}: {
	searchParams: Promise<{ folder?: string; tag?: string; q?: string }>
}) {
	const { folder, tag, q } = await searchParams
	const query = q?.trim() || undefined
	const folderId = folder && /^\d+$/.test(folder) ? Number(folder) : null

	const [tree, tags] = await Promise.all([
		apiGet<LibraryTree>("/library/folders"),
		apiGet<LibraryTagView[]>("/library/tags"),
	])

	if (tag) {
		const params = new URLSearchParams({ tag })
		if (query) params.set("q", query)
		const results = await apiGet<LibrarySearchResult[]>(`/library/search?${params}`)
		return (
			<LibraryLayout tree={tree}>
				<LibraryToolbar
					folders={tree.folders}
					isDocumentAdmin={tree.isDocumentAdmin}
					folder={null}
					tags={tags}
					currentTag={tag}
					query={query}
					members={[]}
				/>
				<h2 className="font-heading text-xl font-bold">
					Tagged “{tag}”{query && <> matching “{query}”</>}
				</h2>
				{results.length === 0 ? (
					<p className="py-8 text-center text-muted-foreground">No files.</p>
				) : (
					<FileList files={results.map((r) => ({ file: r.file, path: r.path }))} />
				)}
			</LibraryLayout>
		)
	}

	const contents = await apiGet<LibraryFolderContents>(
		`/library/folders/${folderId === null ? "root" : folderId}`,
	)
	const members =
		tree.isDocumentAdmin && contents.folder ? await apiGet<LibraryMember[]>("/library/members") : []
	const isEmpty = contents.folders.length === 0 && contents.files.length === 0

	return (
		<LibraryLayout tree={tree} currentId={folderId}>
			<LibraryBreadcrumb path={contents.path} />
			<LibraryToolbar
				folders={tree.folders}
				isDocumentAdmin={tree.isDocumentAdmin}
				folder={contents.folder}
				tags={tags}
				members={members}
			/>
			{isEmpty ? (
				<p className="py-8 text-center text-muted-foreground">No documents yet. Upload one.</p>
			) : (
				<FileList folders={contents.folders} files={contents.files.map((file) => ({ file }))} />
			)}
		</LibraryLayout>
	)
}

/** Laptop: the folder tree beside the contents. Phone: the contents alone. */
function LibraryLayout({
	tree,
	currentId,
	children,
}: {
	tree: LibraryTree
	currentId?: number | null
	children: React.ReactNode
}) {
	return (
		<div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-[16rem_1fr] md:py-8">
			<aside className="hidden md:block">
				<FolderTree folders={tree.folders} currentId={currentId} />
			</aside>
			<div className="min-w-0 space-y-4">{children}</div>
		</div>
	)
}
