import { stat } from "node:fs/promises"
import { basename, extname } from "node:path"

import {
	type ClubDocumentCode,
	type Document,
	DOCUMENT_TYPES,
	type DocumentTypeCode,
	type Photo,
	type StaticDocument,
	type Tag,
	type TagUsage,
} from "@repo/domain/types"

import type { CommandContext } from "./commands"
import { CliError } from "./errors"

/**
 * Club content (admin modernization slice 9): documents, club documents, photos, and tags.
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
	options: { event?: string; season?: string; type?: string },
) {
	const params = new URLSearchParams()
	if (options.event) params.set("eventId", String(positiveId(options.event, "event id")))
	const year = season(options.season)
	if (year !== undefined) params.set("year", String(year))
	const type = documentType(options.type)
	if (type) params.set("type", type)
	const query = params.size ? `?${params}` : ""
	return ctx.api.get<Document[]>(`/documents${query}`)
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

export async function clubDocumentsList(ctx: CommandContext) {
	const [codes, filled] = await Promise.all([
		ctx.api.get<ClubDocumentCode[]>("/club-document-codes"),
		ctx.api.get<StaticDocument[]>("/static-documents"),
	])
	return codes.map((c) => ({ ...c, staticDocument: filled.find((s) => s.code === c.code) ?? null }))
}

/** Points a club document code at a document, filling it or replacing its document. */
export async function clubDocumentsSet(
	ctx: CommandContext,
	code: string,
	documentId: string,
	options: { apply?: boolean },
) {
	const docId = positiveId(documentId, "document id")
	const codes = await ctx.api.get<ClubDocumentCode[]>("/club-document-codes")
	if (!codes.some((c) => c.code === code)) {
		throw new CliError(
			`No club document code ${code}. Codes: ${codes.map((c) => c.code).join(", ")}`,
		)
	}
	const current = (await ctx.api.get<StaticDocument[]>("/static-documents")).find(
		(s) => s.code === code,
	)
	if (!options.apply) {
		const doc = await ctx.api.get<Document>(`/documents/${docId}`)
		return {
			dryRun: true,
			code,
			before: current ? { documentId: current.document.id, title: current.document.title } : null,
			after: { documentId: doc.id, title: doc.title },
		}
	}
	return current
		? ctx.api.request<StaticDocument>("PUT", `/static-documents/${current.id}`, {
				documentId: docId,
			})
		: ctx.api.request<StaticDocument>("POST", "/static-documents", { code, documentId: docId })
}

// ── Photos and tags ────────────────────────────────────────────────────

export function photosList(
	ctx: CommandContext,
	options: { season?: string; tag?: string; limit?: string },
) {
	const params = new URLSearchParams()
	const year = season(options.season)
	if (year !== undefined) params.set("year", String(year))
	if (options.tag) params.set("tag", options.tag)
	if (options.limit) params.set("limit", String(positiveId(options.limit, "limit")))
	const query = params.size ? `?${params}` : ""
	return ctx.api.get<Photo[]>(`/photos${query}`)
}

export function tagsList(ctx: CommandContext) {
	return ctx.api.get<TagUsage[]>("/tags")
}

async function findTag(ctx: CommandContext, tagId: number): Promise<TagUsage> {
	const tag = (await tagsList(ctx)).find((t) => t.id === tagId)
	if (!tag) throw new CliError(`No tag ${tagId}`, 404)
	return tag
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
