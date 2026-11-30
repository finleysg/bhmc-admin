import {
	BadRequestException,
	ConflictException,
	Inject,
	Injectable,
	NotFoundException,
} from "@nestjs/common"
import type { DjangoUser } from "@repo/domain/types"
import {
	type ClubDocumentCode,
	type ClubDocumentSlot,
	type Document,
	DOCUMENT_TYPES,
	type DocumentTypeCode,
	type Page,
	type StaticDocument,
} from "@repo/domain/types"
import { z } from "zod"

import { AuditService, cleared, type AuditContext } from "../audit"
import { parseBody, toPage, type Paging } from "../common"
import { DrizzleService, toDbString, type ClubDocumentCodeRow, type DocumentRow } from "../database"
import { MediaStorageService } from "../media"
import { PublicSiteService } from "../public-site"

import {
	DocumentsRepository,
	type DocumentFilter,
	type DocumentWithEvent,
} from "./documents.repository"
import { toClubDocumentCode, toDocument, toStaticDocument } from "./mappers"

/** An uploaded file, as the controller hands it over. */
export interface DocumentFile {
	filename: string
	contentType: string
	data: Buffer
}

/** Multipart fields arrive as strings; an empty event (or "null") means none. */
const eventId = z.preprocess(
	(v) => (v === "" || v === "null" ? null : v),
	z.coerce.number().int().positive().nullable(),
)

const title = z.string().trim().min(1).max(120)
const documentType = z.enum(
	Object.keys(DOCUMENT_TYPES) as [DocumentTypeCode, ...DocumentTypeCode[]],
)
const year = z.coerce.number().int().min(1900).max(2100)

const documentFields = z.object({
	title,
	documentType,
	year,
	eventId: eventId.optional().transform((v) => v ?? null),
})

/** Only the fields given change: an omitted eventId keeps the document's event. */
const documentUpdate = z.object({
	title: title.optional(),
	documentType: documentType.optional(),
	year: year.optional(),
	eventId: eventId.optional(),
})

const staticDocumentFields = z.object({
	code: z.string().trim().min(1).max(6),
	documentId: z.number().int().positive(),
})

const staticDocumentUpdate = z.object({ documentId: z.number().int().positive() })

/** A club document code's name and location; the code itself is fixed. */
const codeUpdate = z.object({
	displayName: z.string().trim().min(1).max(100).optional(),
	location: z.string().trim().min(1).max(50).optional(),
})

/** The document fields an audit entry compares. */
function audited(row: Pick<DocumentRow, "title" | "documentType" | "year" | "eventId" | "file">) {
	return {
		title: row.title,
		documentType: row.documentType,
		year: row.year,
		eventId: row.eventId,
		file: row.file,
	}
}

const PUBLIC_TAGS = ["documents", "static-documents"]

/**
 * Documents (event results, tee times, club documents...) stored in the public media bucket,
 * and the club documents that fill the fixed document codes. Writes moved here from Django.
 */
@Injectable()
export class DocumentsService {
	constructor(
		@Inject(DrizzleService) private readonly drizzle: DrizzleService,
		@Inject(DocumentsRepository) private readonly repository: DocumentsRepository,
		@Inject(MediaStorageService) private readonly storage: MediaStorageService,
		@Inject(AuditService) private readonly audit: AuditService,
		@Inject(PublicSiteService) private readonly publicSite: PublicSiteService,
	) {}

	private url = (key: string) => this.storage.url(key)

	async list(filter: DocumentFilter, paging: Paging): Promise<Page<Document>> {
		const { rows, total } = await this.repository.list(filter, paging)
		return toPage(
			rows.map((row) => toDocument(row, this.url)),
			total,
			paging,
		)
	}

	async get(id: number): Promise<Document> {
		const row = await this.repository.find(id)
		if (!row) throw new NotFoundException(`Document ${id} not found`)
		return toDocument(row, this.url)
	}

	/** Uploads a file and records its document. */
	async create(
		body: unknown,
		file: DocumentFile | undefined,
		user: DjangoUser,
		context: AuditContext,
	): Promise<Document> {
		const fields = parseBody(documentFields, body)
		if (!file || file.data.length === 0) throw new BadRequestException("A file is required")
		await this.requireEvent(fields.eventId)

		const key = await this.storage.put(
			"documents",
			fields.year,
			file.filename,
			file.data,
			file.contentType,
		)
		const id = await this.drizzle.db.transaction(async (tx) => {
			const values = {
				title: fields.title,
				documentType: fields.documentType,
				year: fields.year,
				eventId: fields.eventId,
				file: key,
				createdBy: `${user.firstName} ${user.lastName}`.trim(),
				lastUpdate: toDbString(new Date()),
			}
			const id = await this.repository.insert(tx, values)
			await this.audit.record(tx, context, {
				operation: "document.create",
				entityType: "document",
				entityId: id,
				eventId: fields.eventId,
				before: {},
				after: audited(values),
			})
			return id
		})
		await this.publicSite.revalidate(PUBLIC_TAGS)
		return this.get(id)
	}

	/** Changes a document's details and, optionally, replaces its file. */
	async update(
		id: number,
		body: unknown,
		file: DocumentFile | undefined,
		context: AuditContext,
	): Promise<Document> {
		const fields = parseBody(documentUpdate, body)
		const existing = await this.repository.find(id)
		if (!existing) throw new NotFoundException(`Document ${id} not found`)
		if (fields.eventId !== undefined) await this.requireEvent(fields.eventId)

		const year = fields.year ?? existing.document.year ?? new Date().getFullYear()
		const key =
			file && file.data.length > 0
				? await this.storage.put("documents", year, file.filename, file.data, file.contentType)
				: undefined

		const changed = await this.drizzle.db.transaction(async (tx) => {
			const before = await this.repository.lock(tx, id)
			if (!before) throw new NotFoundException(`Document ${id} not found`)
			const after = {
				...before,
				...fields,
				...(key ? { file: key } : {}),
			}
			const wrote = await this.audit.record(tx, context, {
				operation: "document.update",
				entityType: "document",
				entityId: id,
				eventId: after.eventId,
				before: audited(before),
				after: audited(after),
			})
			if (wrote) {
				await this.repository.update(tx, id, {
					title: after.title,
					documentType: after.documentType,
					year: after.year,
					eventId: after.eventId,
					file: after.file,
					lastUpdate: toDbString(new Date()),
				})
			}
			return wrote
		})
		if (changed) await this.publicSite.revalidate(PUBLIC_TAGS)
		return this.get(id)
	}

	/** Deletes a document that no club document or announcement links. Its file stays stored. */
	async delete(id: number, context: AuditContext): Promise<void> {
		await this.drizzle.db.transaction(async (tx) => {
			const before = await this.repository.lock(tx, id)
			if (!before) throw new NotFoundException(`Document ${id} not found`)
			const links = await this.repository.links(tx, id)
			if (links.staticDocuments > 0) {
				throw new ConflictException(
					`${before.title} is a club document; remove or replace it on the club documents page first`,
				)
			}
			if (links.announcements > 0) {
				throw new ConflictException(
					`${before.title} is attached to an announcement; remove it from the announcement first`,
				)
			}
			await this.repository.delete(tx, id)
			await this.audit.record(tx, context, {
				operation: "document.delete",
				entityType: "document",
				entityId: id,
				eventId: before.eventId,
				before: audited(before),
				after: cleared(audited(before)),
			})
		})
		await this.publicSite.revalidate(PUBLIC_TAGS)
	}

	private async requireEvent(eventId: number | null): Promise<void> {
		if (eventId === null) return
		if (!(await this.repository.eventExists(this.drizzle.db, eventId))) {
			throw new BadRequestException(`Event ${eventId} does not exist`)
		}
	}

	// ── Club documents ──

	async codes(): Promise<ClubDocumentCode[]> {
		return (await this.repository.codes()).map(toClubDocumentCode)
	}

	/** The club document codes with the documents filling them (the club documents list). */
	async slots(filter: { q?: string }, paging: Paging): Promise<Page<ClubDocumentSlot>> {
		const { rows, total } = await this.repository.slots(filter, paging)
		return toPage(rows.map(this.toSlot), total, paging)
	}

	async slot(code: string): Promise<ClubDocumentSlot> {
		const row = await this.repository.slot(code)
		if (!row) throw new NotFoundException(`${code} is not a club document code`)
		return this.toSlot(row)
	}

	/** Renames a club document code or changes its location. Codes can't be added or removed. */
	async updateCode(code: string, body: unknown, context: AuditContext): Promise<ClubDocumentSlot> {
		const changes = parseBody(codeUpdate, body)
		const wrote = await this.drizzle.db.transaction(async (tx) => {
			const row = await this.repository.lockCode(tx, code)
			if (!row) throw new NotFoundException(`${code} is not a club document code`)
			const before = { displayName: row.displayName, location: row.location }
			const after = { ...before, ...changes }
			const wrote = await this.audit.record(tx, context, {
				operation: "club-document-code.update",
				entityType: "club_document_code",
				entityId: row.id,
				before,
				after,
			})
			if (wrote) await this.repository.updateCode(tx, row.id, after)
			return wrote
		})
		if (wrote) await this.publicSite.revalidate(PUBLIC_TAGS)
		return this.slot(code)
	}

	private toSlot = (row: {
		code: ClubDocumentCodeRow
		staticDocumentId: number | null
		document: DocumentWithEvent | null
	}): ClubDocumentSlot => ({
		...toClubDocumentCode(row.code),
		staticDocumentId: row.staticDocumentId,
		document: row.document ? toDocument(row.document, this.url) : null,
	})

	async staticDocuments(): Promise<StaticDocument[]> {
		return (await this.repository.staticDocuments()).map((r) =>
			toStaticDocument(r.staticDocument, toDocument(r.document, this.url)),
		)
	}

	private async staticDocument(id: number): Promise<StaticDocument> {
		const found = (await this.staticDocuments()).find((s) => s.id === id)
		if (!found) throw new NotFoundException(`Club document ${id} not found`)
		return found
	}

	/** Fills an empty club document code with a document. */
	async createStatic(body: unknown, context: AuditContext): Promise<StaticDocument> {
		const { code, documentId } = parseBody(staticDocumentFields, body)
		const id = await this.drizzle.db.transaction(async (tx) => {
			if (!(await this.repository.codeExists(tx, code))) {
				throw new BadRequestException(`${code} is not a club document code`)
			}
			if (await this.repository.lockStaticByCode(tx, code)) {
				throw new ConflictException(`${code} already has a document; replace it instead`)
			}
			if (!(await this.repository.lock(tx, documentId))) {
				throw new BadRequestException(`Document ${documentId} does not exist`)
			}
			const id = await this.repository.insertStatic(tx, code, documentId)
			await this.audit.record(tx, context, {
				operation: "static-document.create",
				entityType: "static_document",
				entityId: id,
				before: {},
				after: { code, documentId },
			})
			return id
		})
		await this.publicSite.revalidate(PUBLIC_TAGS)
		return this.staticDocument(id)
	}

	/** Points a club document code at a different document. */
	async updateStatic(id: number, body: unknown, context: AuditContext): Promise<StaticDocument> {
		const { documentId } = parseBody(staticDocumentUpdate, body)
		const changed = await this.drizzle.db.transaction(async (tx) => {
			const before = await this.repository.lockStatic(tx, id)
			if (!before) throw new NotFoundException(`Club document ${id} not found`)
			if (!(await this.repository.lock(tx, documentId))) {
				throw new BadRequestException(`Document ${documentId} does not exist`)
			}
			const wrote = await this.audit.record(tx, context, {
				operation: "static-document.update",
				entityType: "static_document",
				entityId: id,
				before: { code: before.code, documentId: before.documentId },
				after: { code: before.code, documentId },
			})
			if (wrote) await this.repository.updateStatic(tx, id, documentId)
			return wrote
		})
		if (changed) await this.publicSite.revalidate(PUBLIC_TAGS)
		return this.staticDocument(id)
	}

	/** Empties a club document code. The document itself is kept. */
	async deleteStatic(id: number, context: AuditContext): Promise<void> {
		await this.drizzle.db.transaction(async (tx) => {
			const before = await this.repository.lockStatic(tx, id)
			if (!before) throw new NotFoundException(`Club document ${id} not found`)
			await this.repository.deleteStatic(tx, id)
			await this.audit.record(tx, context, {
				operation: "static-document.delete",
				entityType: "static_document",
				entityId: id,
				before: { code: before.code, documentId: before.documentId },
				after: { code: null, documentId: null },
			})
		})
		await this.publicSite.revalidate(PUBLIC_TAGS)
	}
}
