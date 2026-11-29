"use client"

import type { LibraryFileVersionView } from "@repo/domain/types"

import { Button } from "@/components/shadcn/button"

import { restoreVersion } from "../actions"
import { formatSize, formatWhen, versionHref } from "../library-utils"
import { useFormAction } from "@/components/forms/use-form-action"

interface VersionListProps {
	fileId: number
	currentVersion: number
	/** Newest first. */
	versions: LibraryFileVersionView[]
	isDocumentAdmin: boolean
}

/** Every version with who uploaded it and when; any can be downloaded, and restored by an admin. */
export function VersionList({
	fileId,
	currentVersion,
	versions,
	isDocumentAdmin,
}: VersionListProps) {
	return (
		<ol className="divide-y rounded-md border" aria-label="Version history">
			{versions.map((v) => (
				<li
					key={v.version}
					className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2 text-sm"
				>
					<span className="font-semibold">v{v.version}</span>
					<span className="min-w-0 flex-1 text-muted-foreground">
						{v.uploadedBy}, {formatWhen(v.uploadedAt)} · {formatSize(v.size)}
						{v.restoredFromVersion !== null && <> · restored from v{v.restoredFromVersion}</>}
						{v.version === currentVersion && <> · current</>}
					</span>
					<Button variant="link" size="sm" asChild>
						<a href={versionHref(fileId, v.version, "attachment")}>Download</a>
					</Button>
					{isDocumentAdmin && v.version !== currentVersion && (
						<RestoreButton fileId={fileId} version={v.version} />
					)}
				</li>
			))}
		</ol>
	)
}

function RestoreButton({ fileId, version }: { fileId: number; version: number }) {
	const { error, isPending, onSubmit } = useFormAction(() => restoreVersion(fileId, version))
	return (
		<form onSubmit={onSubmit} className="flex items-center gap-2">
			<Button type="submit" variant="outline" size="sm" disabled={isPending}>
				{isPending ? "Restoring..." : "Restore this version"}
			</Button>
			{error && <span className="text-destructive">{error}</span>}
		</form>
	)
}
