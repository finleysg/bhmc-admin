import { readFile, stat } from "node:fs/promises"
import { basename, extname } from "node:path"

import {
	type ClubDocumentSlot,
	type ContactMessage,
	type Document,
	DOCUMENT_TYPES,
	type DocumentTypeCode,
	type Page,
	type PageContent,
	type Photo,
	type StaticDocument,
	type Tag,
	type TagUsage,
} from "@repo/domain/types"

import type { CommandContext } from "./commands"
import { CliError } from "./errors"
import { listQuery, type ListOptions } from "./paging"

/**
 * Club content (admin modernization slice 9): documents, club documents, photos, tags, page
 * content, and contact messages.
 * Writes are dry runs unless `apply`.
 */

/** The most a document upload may be (the API's limit). */
const DOCUMENT_MAX_FILE_BYTES = 50 * 1024 * 1024

const CONTENT_TYPES: Record<string, string> = {
	".pdf": "application/pdf",
	".doc": "application/msword",
	".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	".xls": "application/vnd.ms-excel",
	".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	".csv": "text/csv",
	".txt": "text/plain",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".png": "image/png",
}

function positiveId(value: string, what: string): number {
	const n = Number(value)
	if (!Number.isInteger(n) || n <= 0) throw new CliError(`Not a ${what}: ${value}`)
	return n
}

function season(value: string | undefined): number | undefined {
	if (value === undefined) return undefined
	const n = Number(value)
	if (!Number.isInteger(n) || n < 1900 || n > 2100) throw new CliError(`Not a season: ${value}`)
	return n
}

function documentType(value: string | undefined): DocumentTypeCode | undefined {
	if (value === undefined) return undefined
	const code = value.toUpperCase()
	if (!(code in DOCUMENT_TYPES)) {
		const choices = Object.entries(DOCUMENT_TYPES)
			.map(([c, label]) => `${c} (${label})`)
			.join(", ")
		throw new CliError(`Not a document type: ${value}. Types: ${choices}`)
	}
	return code as DocumentTypeCode
}

// ── Documents ──────────────────────────────────────────────────────────

export function documentsList(
	ctx: CommandContext,
	options: ListOptions & { event?: string; season?: string; type?: string },
) {
	const query = listQuery(options, {
		eventId: options.event ? positiveId(options.event, "event id") : undefined,
		year: season(options.season),
		type: documentType(options.type),
	})
	return ctx.api.get<Page<Document>>(`/documents${query}`)
}

/** Uploads a document from disk; its title defaults to the file name. */
export async function documentsUpload(
	ctx: CommandContext,
	path: string,
	options: { type?: string; season?: string; event?: string; title?: string; apply?: boolean },
) {
	const type = documentType(options.type ?? "")
	const year = season(options.season)
	if (!type) throw new CliError("Give --type")
	if (year === undefined) throw new CliError("Give --season")
	const info = await stat(path).catch(() => null)
	if (!info?.isFile()) throw new CliError(`No such file: ${path}`)
	if (info.size > DOCUMENT_MAX_FILE_BYTES) {
		throw new CliError(`${path} is over the ${DOCUMENT_MAX_FILE_BYTES / 1024 / 1024} MB limit`)
	}
	const name = basename(path)
	const fields = {
		title: options.title ?? name.slice(0, name.length - extname(name).length),
		documentType: type,
		year: String(year),
		...(options.event ? { eventId: String(positiveId(options.event, "event id")) } : {}),
	}
	if (!options.apply) {
		return { dryRun: true, wouldUpload: { file: name, size: info.size, ...fields } }
	}
	const contentType = CONTENT_TYPES[extname(name).toLowerCase()] ?? "application/octet-stream"
	return ctx.api.upload<Document>("/documents", path, fields, contentType)
}

export async function documentsUpdate(
	ctx: CommandContext,
	id: string,
	options: { title?: string; type?: string; season?: string; event?: string; apply?: boolean },
) {
	const documentId = positiveId(id, "document id")
	const changes = {
		...(options.title !== undefined ? { title: options.title } : {}),
		...(options.type !== undefined ? { documentType: documentType(options.type) } : {}),
		...(options.season !== undefined ? { year: season(options.season) } : {}),
		...(options.event !== undefined
			? { eventId: options.event === "none" ? null : positiveId(options.event, "event id") }
			: {}),
	}
	if (Object.keys(changes).length === 0) {
		throw new CliError("Give --title, --type, --season, or --event")
	}
	if (!options.apply) {
		const doc = await ctx.api.get<Document>(`/documents/${documentId}`)
		const before = {
			title: doc.title,
			documentType: doc.documentType,
			year: doc.year,
			eventId: doc.event,
		}
		return { dryRun: true, documentId, before, after: { ...before, ...changes } }
	}
	return ctx.api.request<Document>("PATCH", `/documents/${documentId}`, changes)
}

export async function documentsDelete(
	ctx: CommandContext,
	id: string,
	options: { apply?: boolean },
) {
	const documentId = positiveId(id, "document id")
	if (!options.apply) {
		const doc = await ctx.api.get<Document>(`/documents/${documentId}`)
		return { dryRun: true, wouldDelete: { id: doc.id, title: doc.title, file: doc.file } }
	}
	await ctx.api.request("DELETE", `/documents/${documentId}`)
	return { deleted: documentId }
}

// ── Club documents ─────────────────────────────────────────────────────

/** The club document codes, each with the document filling it. */
export function clubDocumentsList(ctx: CommandContext, options: ListOptions) {
	return ctx.api.get<Page<ClubDocumentSlot>>(`/club-document-codes${listQuery(options)}`)
}

/** Points a club document code at a document, filling it or replacing its document. */
export async function clubDocumentsSet(
	ctx: CommandContext,
	code: string,
	documentId: string,
	options: { apply?: boolean },
) {
	const docId = positiveId(documentId, "document id")
	const slot = await ctx.api
		.get<ClubDocumentSlot>(`/club-document-codes/${encodeURIComponent(code)}`)
		.catch((error: unknown) => {
			if (error instanceof CliError && error.status === 404) {
				throw new CliError(`No club document code ${code}`, 404)
			}
			throw error
		})
	if (!options.apply) {
		const doc = await ctx.api.get<Document>(`/documents/${docId}`)
		return {
			dryRun: true,
			code,
			before: slot.document ? { documentId: slot.document.id, title: slot.document.title } : null,
			after: { documentId: doc.id, title: doc.title },
		}
	}
	return slot.staticDocumentId !== null
		? ctx.api.request<StaticDocument>("PUT", `/static-documents/${slot.staticDocumentId}`, {
				documentId: docId,
			})
		: ctx.api.request<StaticDocument>("POST", "/static-documents", { code, documentId: docId })
}

/** Renames a club document code or changes its location. The code itself is fixed. */
export async function clubDocumentsUpdate(
	ctx: CommandContext,
	code: string,
	options: { name?: string; location?: string; apply?: boolean },
) {
	const changes = given({ displayName: options.name, location: options.location })
	if (Object.keys(changes).length === 0) throw new CliError("Give --name or --location")
	const path = `/club-document-codes/${encodeURIComponent(code)}`
	if (!options.apply) {
		const slot = await ctx.api.get<ClubDocumentSlot>(path)
		const before = { displayName: slot.displayName, location: slot.location }
		return { dryRun: true, code, before, after: { ...before, ...changes } }
	}
	return ctx.api.request<ClubDocumentSlot>("PATCH", path, changes)
}

// ── Photos and tags ────────────────────────────────────────────────────

export function photosList(
	ctx: CommandContext,
	options: ListOptions & { season?: string; tag?: string },
) {
	const query = listQuery(options, { year: season(options.season), tag: options.tag })
	return ctx.api.get<Page<Photo>>(`/photos${query}`)
}

export function tagsList(ctx: CommandContext, options: ListOptions) {
	return ctx.api.get<Page<TagUsage>>(`/tags${listQuery(options)}`)
}

function findTag(ctx: CommandContext, tagId: number): Promise<TagUsage> {
	return ctx.api.get<TagUsage>(`/tags/${tagId}`)
}

export async function tagsRename(
	ctx: CommandContext,
	id: string,
	name: string,
	options: { apply?: boolean },
) {
	const tagId = positiveId(id, "tag id")
	if (!options.apply) {
		const tag = await findTag(ctx, tagId)
		return { dryRun: true, tagId, before: { name: tag.name }, after: { name } }
	}
	return ctx.api.request<Tag>("PATCH", `/tags/${tagId}`, { name })
}

export async function tagsDelete(ctx: CommandContext, id: string, options: { apply?: boolean }) {
	const tagId = positiveId(id, "tag id")
	if (!options.apply) {
		const tag = await findTag(ctx, tagId)
		const uses = tag.photos + tag.documents + tag.events
		return { dryRun: true, wouldDelete: tag, refused: uses > 0 ? "The tag is in use" : null }
	}
	await ctx.api.request("DELETE", `/tags/${tagId}`)
	return { deleted: tagId }
}

// ── Page content and contact messages ──────────────────────────────────

/** The options given; missing ones are left out. */
function given<T extends Record<string, unknown>>(fields: T): Partial<T> {
	return Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as Partial<T>
}

/** The titled markdown blocks on public pages, by key. */
export function pageContentList(ctx: CommandContext, options: ListOptions) {
	return ctx.api.get<Page<PageContent>>(`/page-content${listQuery(options)}`)
}

export function pageContentShow(ctx: CommandContext, id: string) {
	return ctx.api.get<PageContent>(`/page-content/${positiveId(id, "page content id")}`)
}

type PageContentOptions = { title?: string; file?: string; apply?: boolean }

/**
 * Changes a page content's title (an empty --title removes the heading) or its text, read from
 * a markdown file (--file). Keys are fixed.
 */
export async function pageContentUpdate(
	ctx: CommandContext,
	id: string,
	options: PageContentOptions,
) {
	const pageContentId = positiveId(id, "page content id")
	let content: string | undefined
	if (options.file !== undefined) {
		content = await readFile(options.file, "utf8").catch(() => {
			throw new CliError(`No such file: ${options.file}`)
		})
	}
	const title = options.title === undefined ? undefined : options.title.trim() || null
	const changes = given({ title, content })
	if (Object.keys(changes).length === 0) throw new CliError("Give --title or --file")
	if (!options.apply) {
		const current = await pageContentShow(ctx, id)
		const before = { title: current.title, content: current.content }
		return {
			dryRun: true,
			pageContentId,
			key: current.key,
			before,
			after: { ...before, ...changes },
		}
	}
	return ctx.api.request<PageContent>("PATCH", `/page-content/${pageContentId}`, changes)
}

/** Messages sent from the public contact page, newest first. */
export function contactMessagesList(ctx: CommandContext, options: ListOptions) {
	return ctx.api.get<Page<ContactMessage>>(`/contact-messages${listQuery(options)}`)
}

export function contactMessagesShow(ctx: CommandContext, id: string) {
	return ctx.api.get<ContactMessage>(`/contact-messages/${positiveId(id, "message id")}`)
}
