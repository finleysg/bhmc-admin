import {
	Body,
	Controller,
	Delete,
	Get,
	HttpCode,
	Inject,
	Param,
	ParseIntPipe,
	Patch,
	Post,
	Put,
	Query,
	Req,
	UploadedFile,
	UseInterceptors,
} from "@nestjs/common"
import { FileInterceptor } from "@nestjs/platform-express"
import type { ClubDocumentSlot, Document, Page, StaticDocument } from "@repo/domain/types"

import { Audit, type AuditContext } from "../audit"
import { ClubAdmin, Roles, type AuthenticatedRequest } from "../auth"
import { parsePaging, searchTerm } from "../common"

import type { DocumentFilter } from "./documents.repository"
import { DocumentsService, type DocumentFile } from "./documents.service"

/** The most a document upload may be. */
export const DOCUMENT_MAX_FILE_BYTES = 50 * 1024 * 1024

/** The fields of multer's file that documents read. */
interface UploadedDocumentFile {
	originalname: string
	mimetype: string
	buffer: Buffer
}

const uploadInterceptor = () =>
	FileInterceptor("file", { limits: { fileSize: DOCUMENT_MAX_FILE_BYTES, files: 1 } })

function documentFile(file: UploadedDocumentFile | undefined): DocumentFile | undefined {
	if (!file) return undefined
	return {
		// Multer decodes the multipart filename as latin1; browsers send UTF-8.
		filename: Buffer.from(file.originalname, "latin1").toString("utf8"),
		contentType: file.mimetype || "application/octet-stream",
		data: file.buffer,
	}
}

function positiveInt(value: string | undefined): number | undefined {
	if (value === undefined || value === "") return undefined
	const n = Number(value)
	return Number.isInteger(n) && n > 0 ? n : undefined
}

/**
 * Documents. Event Admins post results and tee times; Club Admins post club documents.
 * Multipart bodies carry `file` plus title, documentType, year, and eventId.
 */
@Controller("documents")
@Roles("event-admin", "club-admin")
export class DocumentsController {
	constructor(@Inject(DocumentsService) private readonly service: DocumentsService) {}

	@Get()
	list(
		@Query()
		query: {
			q?: string
			year?: string
			eventId?: string
			type?: string
			page?: string
			pageSize?: string
		},
	): Promise<Page<Document>> {
		const filter: DocumentFilter = {
			q: searchTerm(query.q),
			year: positiveInt(query.year),
			eventId: positiveInt(query.eventId),
			documentType: searchTerm(query.type),
		}
		return this.service.list(filter, parsePaging(query))
	}

	@Get(":id")
	get(@Param("id", ParseIntPipe) id: number): Promise<Document> {
		return this.service.get(id)
	}

	@Post()
	@UseInterceptors(uploadInterceptor())
	create(
		@Req() req: AuthenticatedRequest,
		@UploadedFile() file: UploadedDocumentFile | undefined,
		@Body() body: unknown,
		@Audit() audit: AuditContext,
	): Promise<Document> {
		return this.service.create(body ?? {}, documentFile(file), req.user, audit)
	}

	@Patch(":id")
	@UseInterceptors(uploadInterceptor())
	update(
		@Param("id", ParseIntPipe) id: number,
		@UploadedFile() file: UploadedDocumentFile | undefined,
		@Body() body: unknown,
		@Audit() audit: AuditContext,
	): Promise<Document> {
		return this.service.update(id, body ?? {}, documentFile(file), audit)
	}

	@Delete(":id")
	@HttpCode(204)
	delete(@Param("id", ParseIntPipe) id: number, @Audit() audit: AuditContext): Promise<void> {
		return this.service.delete(id, audit)
	}
}

/** The fixed club document codes and the documents filling them (Club Admin). */
@Controller()
@ClubAdmin()
export class ClubDocumentsController {
	constructor(@Inject(DocumentsService) private readonly service: DocumentsService) {}

	/** The club document codes, each with the document filling it (paged, ADR 0008). */
	@Get("club-document-codes")
	codes(
		@Query() query: { q?: string; page?: string; pageSize?: string },
	): Promise<Page<ClubDocumentSlot>> {
		return this.service.slots({ q: searchTerm(query.q) }, parsePaging(query))
	}

	@Get("club-document-codes/:code")
	code(@Param("code") code: string): Promise<ClubDocumentSlot> {
		return this.service.slot(code)
	}

	/** Renames a club document code or changes its location. */
	@Patch("club-document-codes/:code")
	updateCode(
		@Param("code") code: string,
		@Body() body: unknown,
		@Audit() audit: AuditContext,
	): Promise<ClubDocumentSlot> {
		return this.service.updateCode(code, body ?? {}, audit)
	}

	@Get("static-documents")
	staticDocuments(): Promise<StaticDocument[]> {
		return this.service.staticDocuments()
	}

	@Post("static-documents")
	createStatic(@Body() body: unknown, @Audit() audit: AuditContext): Promise<StaticDocument> {
		return this.service.createStatic(body ?? {}, audit)
	}

	@Put("static-documents/:id")
	updateStatic(
		@Param("id", ParseIntPipe) id: number,
		@Body() body: unknown,
		@Audit() audit: AuditContext,
	): Promise<StaticDocument> {
		return this.service.updateStatic(id, body ?? {}, audit)
	}

	@Delete("static-documents/:id")
	@HttpCode(204)
	deleteStatic(@Param("id", ParseIntPipe) id: number, @Audit() audit: AuditContext): Promise<void> {
		return this.service.deleteStatic(id, audit)
	}
}
