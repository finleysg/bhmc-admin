import { stat } from "node:fs/promises"
import { basename } from "node:path"

import { normalizeLibraryName, sameLibraryName } from "@repo/domain/functions"

import {
	LIBRARY_MAX_BULK_FILES,
	LIBRARY_MAX_FILE_BYTES,
	type LibraryBulkResult,
	type LibraryFileDetail,
	type LibraryFileItem,
	type LibraryFileText,
	type LibraryFolderContents,
	type LibraryFolderNode,
	type LibrarySearchResult,
	type LibraryTagRef,
	type LibraryTagView,
	type LibraryTree,
} from "@repo/domain/types"

import type { CommandContext } from "./commands"
import { CliError } from "./errors"

/**
 * The Document Library (ADR 0007). The API enforces visibility (hidden items answer 404) and
 * document-admin rights; writes are dry runs unless `apply`.
 */

/** "root" (or nothing) for the top of the library, otherwise a folder id. */
function folderRef(value: string | undefined): "root" | number {
	if (value === undefined || value === "root") return "root"
	return positiveId(value, "folder id")
}

const folderValue = (ref: "root" | number) => (ref === "root" ? null : ref)

function positiveId(value: string, what: string): number {
	const n = Number(value)
	if (!Number.isInteger(n) || n <= 0) throw new CliError(`Not a ${what}: ${value}`)
	return n
}

const fileId = (value: string) => positiveId(value, "file id")

async function requireDocumentAdmin(ctx: CommandContext): Promise<void> {
	const tree = await ctx.api.get<LibraryTree>("/library/folders")
	if (!tree.isDocumentAdmin) {
		throw new CliError("Only document admins (Board and Document Admin) can do this", 403)
	}
}

// ── Reading ──────────────────────────────────────────────────────────

export function libraryFolders(ctx: CommandContext) {
	return ctx.api.get<LibraryTree>("/library/folders")
}

export function libraryList(ctx: CommandContext, folder?: string) {
	return ctx.api.get<LibraryFolderContents>(`/library/folders/${folderRef(folder)}`)
}

export function libraryFile(ctx: CommandContext, id: string) {
	return ctx.api.get<LibraryFileDetail>(`/library/files/${fileId(id)}`)
}

export function libraryText(ctx: CommandContext, id: string, options: { offset?: string }) {
	const offset = options.offset ? `?offset=${encodeURIComponent(options.offset)}` : ""
	return ctx.api.get<LibraryFileText>(`/library/files/${fileId(id)}/text${offset}`)
}

export function librarySearch(
	ctx: CommandContext,
	query: string | undefined,
	options: { tag?: string },
) {
	if (!query?.trim() && !options.tag?.trim())
		throw new CliError("Give search words, --tag, or both")
	const params = new URLSearchParams()
	if (query) params.set("q", query)
	if (options.tag) params.set("tag", options.tag)
	return ctx.api.get<LibrarySearchResult[]>(`/library/search?${params}`)
}

/** A 5-minute download link to a version, the current one unless --version is given. */
export async function libraryUrl(ctx: CommandContext, id: string, options: { version?: string }) {
	const fid = fileId(id)
	const version = options.version
		? positiveId(options.version, "version")
		: (await libraryFile(ctx, id)).version
	return ctx.api.get<{ url: string }>(`/library/files/${fid}/versions/${version}/url`)
}

export function libraryTags(ctx: CommandContext) {
	return ctx.api.get<LibraryTagView[]>("/library/tags")
}

// ── Light writes ─────────────────────────────────────────────────────

/** Replaces a file's tags. */
export async function librarySetTags(
	ctx: CommandContext,
	id: string,
	names: string[],
	options: { apply?: boolean },
) {
	const fid = fileId(id)
	if (!options.apply) {
		const file = await libraryFile(ctx, id)
		return {
			dryRun: true,
			file: { id: file.id, name: file.name },
			before: file.tags.map((t) => t.name),
			after: names,
		}
	}
	return ctx.api.request<LibraryTagRef[]>("PUT", `/library/files/${fid}/tags`, { names })
}

/** Renames a file (keeping its extension), moves it, or both. Document admins only. */
export async function libraryUpdateFile(
	ctx: CommandContext,
	id: string,
	options: { name?: string; folder?: string; apply?: boolean },
) {
	const fid = fileId(id)
	await requireDocumentAdmin(ctx)
	if (options.name === undefined && options.folder === undefined) {
		throw new CliError("Give --name, --folder, or both")
	}
	const body = {
		...(options.name !== undefined ? { name: options.name } : {}),
		...(options.folder !== undefined ? { folderId: folderValue(folderRef(options.folder)) } : {}),
	}
	if (!options.apply) {
		const file = await libraryFile(ctx, id)
		const before = { name: file.name, folderId: file.folderId }
		return { dryRun: true, fileId: fid, before, after: { ...before, ...body } }
	}
	return ctx.api.request<LibraryFileItem>("PATCH", `/library/files/${fid}`, body)
}

/** Creates a folder at the top level or inside --parent. Document admins only. */
export async function libraryCreateFolder(
	ctx: CommandContext,
	name: string,
	options: { parent?: string; apply?: boolean },
) {
	const parent = folderRef(options.parent)
	await requireDocumentAdmin(ctx)
	if (!options.apply) {
		const contents = await libraryList(ctx, String(parent))
		const nameTaken = contents.folders.some((f) => sameLibraryName(f.name, name))
		return {
			dryRun: true,
			wouldCreate: { name, parentId: folderValue(parent) },
			path: contents.path,
			nameTaken,
		}
	}
	return ctx.api.request<LibraryFolderNode>("POST", "/library/folders", {
		name,
		parentId: folderValue(parent),
	})
}

/** Renames a folder, moves it (with its contents), or both. Document admins only. */
export async function libraryUpdateFolder(
	ctx: CommandContext,
	id: string,
	options: { name?: string; parent?: string; apply?: boolean },
) {
	const folderId = positiveId(id, "folder id")
	await requireDocumentAdmin(ctx)
	if (options.name === undefined && options.parent === undefined) {
		throw new CliError("Give --name, --parent, or both")
	}
	const body = {
		...(options.name !== undefined ? { name: options.name } : {}),
		...(options.parent !== undefined ? { parentId: folderValue(folderRef(options.parent)) } : {}),
	}
	if (!options.apply) {
		const { folder } = await libraryList(ctx, String(folderId))
		const before = { name: folder!.name, parentId: folder!.parentId }
		return { dryRun: true, folderId, before, after: { ...before, ...body } }
	}
	return ctx.api.request<LibraryFolderNode>("PATCH", `/library/folders/${folderId}`, body)
}

// ── Bulk file changes (all or none; the API's dry run runs every check) ──

function fileIds(ids: string[]): number[] {
	if (ids.length === 0) throw new CliError("Give at least one file id")
	if (ids.length > LIBRARY_MAX_BULK_FILES) {
		throw new CliError(`Give at most ${LIBRARY_MAX_BULK_FILES} file ids at a time`)
	}
	return ids.map(fileId)
}

/** Moves files into one folder. Document admins only. */
export function libraryMoveFiles(
	ctx: CommandContext,
	ids: string[],
	options: { folder?: string; apply?: boolean },
) {
	if (options.folder === undefined) throw new CliError("Give --folder <id|root>")
	return ctx.api.request<LibraryBulkResult>("POST", "/library/files/bulk-move", {
		fileIds: fileIds(ids),
		folderId: folderValue(folderRef(options.folder)),
		dryRun: !options.apply,
	})
}

/** Moves files to Trash, each its own Trash entry. Document admins only. */
export function libraryDeleteFiles(
	ctx: CommandContext,
	ids: string[],
	options: { apply?: boolean },
) {
	return ctx.api.request<LibraryBulkResult>("POST", "/library/files/bulk-delete", {
		fileIds: fileIds(ids),
		dryRun: !options.apply,
	})
}

/** Adds and removes tags on files, keeping their other tags. */
export function libraryTagFiles(
	ctx: CommandContext,
	ids: string[],
	options: { add?: string[]; remove?: string[]; apply?: boolean },
) {
	const add = options.add ?? []
	const remove = options.remove ?? []
	if (add.length === 0 && remove.length === 0) throw new CliError("Give --add, --remove, or both")
	return ctx.api.request<LibraryBulkResult>("POST", "/library/files/bulk-tags", {
		fileIds: fileIds(ids),
		add,
		remove,
		dryRun: !options.apply,
	})
}

// ── Uploads (CLI only: the file streams from disk, never through an agent) ──

type OnConflict = "version" | "keep-both"

async function localFile(path: string) {
	const info = await stat(path).catch(() => null)
	if (!info?.isFile()) throw new CliError(`No such file: ${path}`)
	if (info.size > LIBRARY_MAX_FILE_BYTES) {
		throw new CliError(`${path} is over the ${LIBRARY_MAX_FILE_BYTES / 1024 / 1024} MB limit`)
	}
	// The name the API saves it under, so previews match what an upload does.
	return { name: normalizeLibraryName(basename(path)), size: info.size }
}

/**
 * Uploads a file into a folder under its own name. When the folder already has a file with
 * that name, --on-conflict version adds a new version of it and keep-both saves a "(2)" copy;
 * without it the API refuses.
 */
export async function libraryUpload(
	ctx: CommandContext,
	path: string,
	options: { folder?: string; onConflict?: string; apply?: boolean },
) {
	const folder = folderRef(options.folder)
	const onConflict = options.onConflict as OnConflict | undefined
	if (onConflict !== undefined && onConflict !== "version" && onConflict !== "keep-both") {
		throw new CliError("--on-conflict must be version or keep-both")
	}
	const file = await localFile(path)
	if (!options.apply) {
		const contents = await libraryList(ctx, String(folder))
		const existing = contents.files.find((f) => sameLibraryName(f.name, file.name))
		return {
			dryRun: true,
			file,
			folder: { id: folderValue(folder), path: contents.path },
			existing: existing
				? { id: existing.id, name: existing.name, version: existing.version }
				: null,
			outcome: !existing
				? "new file"
				: onConflict === "version"
					? `version ${existing.version + 1} of file ${existing.id}`
					: onConflict === "keep-both"
						? "a copy with a (2) suffix"
						: "refused: the name is taken; pass --on-conflict version or keep-both",
		}
	}
	return ctx.api.upload<LibraryFileItem>(
		`/library/folders/${folder}/files`,
		path,
		onConflict ? { onConflict } : {},
	)
}

/** Adds a file from disk as the next version of a library file (same type). */
export async function libraryAddVersion(
	ctx: CommandContext,
	id: string,
	path: string,
	options: { apply?: boolean },
) {
	const fid = fileId(id)
	const file = await localFile(path)
	if (!options.apply) {
		const current = await libraryFile(ctx, id)
		return {
			dryRun: true,
			file,
			libraryFile: { id: current.id, name: current.name, version: current.version },
			wouldAddVersion: current.version + 1,
		}
	}
	return ctx.api.upload<LibraryFileItem>(`/library/files/${fid}/versions`, path)
}
