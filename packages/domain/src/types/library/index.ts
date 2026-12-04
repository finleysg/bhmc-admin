import type { DocumentTypeCode } from "../documents"

/**
 * Document Library: private board documents in the admin (ADR 0007).
 * Ids are numbers; a folder id of null means the library root.
 */

import type { AdminRole } from "../auth/user"

/**
 * Roles a restricted folder can be limited to. Board is left out (every library user holds
 * it), and so is Document Admin (document admins always see every folder).
 */
export const LIBRARY_RESTRICTABLE_ROLES: AdminRole[] = ["club-admin", "event-admin"]

/** Largest file the library accepts. */
export const LIBRARY_MAX_FILE_BYTES = 50 * 1024 * 1024

/** Folders nest at most this many levels (a top-level folder is level 1). */
export const LIBRARY_MAX_DEPTH = 4

/** Most files one bulk move, delete, or tag request can change. */
export const LIBRARY_MAX_BULK_FILES = 500

/** Allowed file extensions (lower case, no dot) and the content type each is stored and served as. */
export const LIBRARY_FILE_TYPES: Record<string, string> = {
	pdf: "application/pdf",
	doc: "application/msword",
	docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	xls: "application/vnd.ms-excel",
	xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	ppt: "application/vnd.ms-powerpoint",
	pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
	jpg: "image/jpeg",
	jpeg: "image/jpeg",
	png: "image/png",
	gif: "image/gif",
	webp: "image/webp",
	txt: "text/plain",
	csv: "text/csv",
	md: "text/markdown",
}

/** How the browser shows a file: PDFs and images open inline, everything else downloads. */
export type LibraryPreviewKind = "pdf" | "image" | null

export type LibraryDisposition = "inline" | "attachment"

/** One step of a folder path, outermost first. */
export interface LibraryPathItem {
	id: number
	name: string
}

export interface LibraryTagRef {
	id: number
	name: string
}

/** A folder in the visible tree. */
export interface LibraryFolderNode {
	id: number
	name: string
	parentId: number | null
	restricted: boolean
}

/** GET /library/folders */
export interface LibraryTree {
	folders: LibraryFolderNode[]
	/** Board member who also holds Document Admin (or a superuser). */
	isDocumentAdmin: boolean
}

/** A file as listed in a folder, a tag view, or search results. */
export interface LibraryFileItem {
	id: number
	name: string
	folderId: number | null
	contentType: string
	size: number
	/** Current version number. */
	version: number
	versionCount: number
	tags: LibraryTagRef[]
	updatedAt: string
	updatedBy: string
	/** Set when the file is published to the public site (it stays public wherever it's moved). */
	published: LibraryPublicationRef | null
}

/** How a library file appears on the public site (ADR 0007, amended). */
export interface LibraryPublicationRef {
	title: string
	documentType: DocumentTypeCode
	/** The event whose page lists it, if any. */
	eventId: number | null
}

/** GET /library/folders/:id (or /library/folders/root) */
export interface LibraryFolderContents {
	/** Null for the root. */
	folder: {
		id: number
		name: string
		parentId: number | null
		restricted: boolean
		/** Roles whose board members may see a restricted folder; only sent to document admins. */
		roles: AdminRole[] | null
	} | null
	/** Breadcrumb, outermost first, ending with this folder. Empty for the root. */
	path: LibraryPathItem[]
	folders: LibraryFolderNode[]
	files: LibraryFileItem[]
}

export interface LibraryFileVersionView {
	version: number
	originalFilename: string
	contentType: string
	size: number
	uploadedAt: string
	uploadedBy: string
	/** Set when this version restored an earlier one. */
	restoredFromVersion: number | null
}

/** GET /library/files/:id */
export interface LibraryFileDetail extends LibraryFileItem {
	/** The file's folder path, outermost first. Empty at the root. */
	path: LibraryPathItem[]
	preview: LibraryPreviewKind
	createdAt: string
	createdBy: string
	/** Newest first. */
	versions: LibraryFileVersionView[]
}

/** GET /library/files/:id/text?offset= : the current version's extracted text, one page at a time. */
export interface LibraryFileText {
	fileId: number
	name: string
	version: number | null
	/** Where this page starts, in characters. */
	offset: number
	/** The whole text's length; 0 when nothing was extracted. */
	totalLength: number
	/** This page, or null when no text was extracted (e.g. a scanned PDF or an image). */
	text: string | null
	/** More text follows; ask again with offset + text.length. */
	truncated: boolean
}

/** POST /library/folders/:id/files answers 409 with this when the name is taken and no choice was given. */
export interface LibraryUploadConflict {
	message: string
	conflict: { fileId: number; name: string }
}

export type LibraryUploadConflictChoice = "version" | "keep-both"

/** GET /library/search?q=&tag= */
export interface LibrarySearchResult {
	file: LibraryFileItem
	path: LibraryPathItem[]
	/** Text around the first match inside the file, when the match was in its contents. */
	snippet: string | null
}

/** GET /library/tags */
export interface LibraryTagView {
	id: number
	name: string
	/** Files using the tag that the requester can see (not in Trash). */
	fileCount: number
}

/** GET /library/trash: one row per deletion (a deleted folder stands for its whole subtree). */
export interface LibraryTrashItem {
	type: "folder" | "file"
	id: number
	name: string
	/** Where it was, e.g. "Minutes / 2026". Empty at the root. */
	location: string
	/** The parent folder is itself in Trash, so a restore goes to the root or a chosen folder. */
	parentInTrash: boolean
	deletedAt: string
	deletedBy: string
}

/** The part of a file a bulk change touches: its folder, its tags, or whether it is in Trash. */
export interface LibraryBulkFileState {
	folderId?: number | null
	tags?: string[]
	inTrash?: boolean
}

/** One file a bulk change changes (or, in a dry run, would change). */
export interface LibraryBulkChange {
	fileId: number
	name: string
	before: LibraryBulkFileState
	after: LibraryBulkFileState
}

/**
 * POST /library/files/bulk-move, bulk-delete, and bulk-tags. With `dryRun: true` in the body,
 * every check runs and the changes are listed, but nothing is changed.
 */
export interface LibraryBulkResult {
	dryRun: boolean
	/** Files changed: files already in the target folder, or whose tags already match, are left out. */
	count: number
	changes: LibraryBulkChange[]
}

/**
 * A library file published to the public site (ADR 0007, amended). Open it through the public
 * route `GET /public/library/:id` (inline for PDFs and images; `?download=1` to download).
 */
export interface PublishedDocument {
	/** The library file id. */
	id: number
	title: string
	documentType: DocumentTypeCode
	/** When the current version was uploaded (ISO). */
	updatedAt: string
}
