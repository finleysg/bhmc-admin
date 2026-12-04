import Link from "next/link"

import {
	DOCUMENT_TYPES,
	type LibraryFileDetail,
	type LibraryTagView,
	type LibraryTree,
} from "@repo/domain/types"

import { DetailItem, DetailList } from "@/components/detail-list"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/shadcn/card"
import { apiGet } from "@/lib/server-api"

import { FileActions } from "../../components/file-actions"
import { FileIcon } from "../../components/file-icon"
import { LibraryBreadcrumb } from "../../components/library-breadcrumb"
import { PublicBadge } from "../../components/public-badge"
import { TagPicker } from "../../components/tag-picker"
import { VersionList } from "../../components/version-list"
import { formatSize, formatWhen, versionHref } from "../../library-utils"

export default async function LibraryFilePage({ params }: { params: Promise<{ fileId: string }> }) {
	const { fileId } = await params
	const [file, tree, tags] = await Promise.all([
		apiGet<LibraryFileDetail>(`/library/files/${encodeURIComponent(fileId)}`),
		apiGet<LibraryTree>("/library/folders"),
		apiGet<LibraryTagView[]>("/library/tags"),
	])
	const current = file.versions.find((v) => v.version === file.version)
	const inline = versionHref(file.id, file.version, "inline")
	// The public site as a browser reaches it, for the published file's public link.
	const publicSite = process.env.PUBLIC_SITE_URL

	return (
		<div className="mx-auto max-w-5xl space-y-6 md:py-8">
			<LibraryBreadcrumb path={file.path} current={file.name} />
			<div className="flex items-start gap-3">
				<FileIcon contentType={file.contentType} className="mt-1 size-6" />
				<h2 className="font-heading text-2xl font-bold break-words">{file.name}</h2>
				{file.published && <PublicBadge published={file.published} />}
			</div>
			<FileActions file={file} folders={tree.folders} isDocumentAdmin={tree.isDocumentAdmin} />

			{file.preview === "pdf" && (
				<iframe
					src={inline}
					title={`Preview of ${file.name}`}
					className="h-[75vh] w-full rounded-md border"
				/>
			)}
			{file.preview === "image" && (
				// eslint-disable-next-line @next/no-img-element -- a short-lived signed URL, not an optimizable asset
				<img src={inline} alt={file.name} className="max-h-[75vh] max-w-full rounded-md border" />
			)}

			<Card>
				<CardHeader>
					<CardTitle className="font-heading">Details</CardTitle>
				</CardHeader>
				<CardContent className="space-y-4">
					<DetailList>
						<DetailItem
							label="Folder"
							value={file.path.length === 0 ? "Library" : file.path.map((p) => p.name).join(" / ")}
						/>
						<DetailItem label="Size" value={formatSize(file.size)} />
						<DetailItem label="Current version" value={`v${file.version}`} />
						<DetailItem label="Uploaded by" value={current?.uploadedBy} />
						<DetailItem label="Uploaded" value={current && formatWhen(current.uploadedAt)} />
						<DetailItem
							label="Added"
							value={`${formatWhen(file.createdAt)} by ${file.createdBy}`}
						/>
						{file.published && (
							<DetailItem
								label="Public site"
								value={
									<span className="flex flex-wrap gap-x-3">
										<span>
											{DOCUMENT_TYPES[file.published.documentType]}: {file.published.title}
										</span>
										{publicSite && (
											<a
												href={`${publicSite}/api/library/${file.id}`}
												target="_blank"
												rel="noopener noreferrer"
												className="text-primary underline-offset-4 hover:underline"
											>
												Public link
											</a>
										)}
										{file.published.eventId && (
											<Link
												href={`/events/${file.published.eventId}/preparation`}
												className="text-primary underline-offset-4 hover:underline"
											>
												Event
											</Link>
										)}
									</span>
								}
							/>
						)}
					</DetailList>
					<TagPicker fileId={file.id} tags={file.tags} allTags={tags} />
				</CardContent>
			</Card>

			<section className="space-y-2">
				<h3 className="font-heading text-lg font-bold">Version history</h3>
				<VersionList
					fileId={file.id}
					currentVersion={file.version}
					versions={file.versions}
					isDocumentAdmin={tree.isDocumentAdmin}
				/>
			</section>
		</div>
	)
}
