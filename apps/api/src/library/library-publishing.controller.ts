import {
	BadRequestException,
	Controller,
	Get,
	HttpException,
	Inject,
	Param,
	ParseIntPipe,
	Post,
	Query,
	Res,
	UploadedFiles,
	UseInterceptors,
} from "@nestjs/common"
import { FilesInterceptor } from "@nestjs/platform-express"
import { LIBRARY_MAX_FILE_BYTES, type PublishedDocument } from "@repo/domain/types"
import type { Response } from "express"

import { EventAdmin, Public } from "../auth"

import { Actor, uploadInput, type UploadedLibraryFile } from "./library.controller"
import { LibraryPublishingService } from "./library-publishing.service"
import type { LibraryActor } from "./library.service"

/** A tee sheet and a flights report per division, at most. */
const MAX_FILES = 12

/** The outcome of one uploaded file: published, or why not. */
export type EventDocumentUpload =
	{ filename: string; document: PublishedDocument } | { filename: string; error: string }

/**
 * Published library files, for anyone: the bucket stays private, and each request is answered
 * with a redirect to a short-lived signed link (ADR 0007, amended).
 */
@Controller("public")
@Public()
export class PublicLibraryController {
	constructor(
		@Inject(LibraryPublishingService) private readonly publishing: LibraryPublishingService,
	) {}

	/** Opens a published file (PDFs inline), or downloads it with `?download=1`. */
	@Get("library/:fileId")
	async open(
		@Param("fileId", ParseIntPipe) fileId: number,
		@Query("download") download: string | undefined,
		@Res() res: Response,
	): Promise<void> {
		const url = await this.publishing.publicUrl(fileId, download ? "attachment" : "inline")
		// Each request gets a fresh signed link; never cache the redirect.
		res.setHeader("Cache-Control", "no-store")
		res.redirect(302, url)
	}

	@Get("events/:eventId/documents")
	documents(@Param("eventId", ParseIntPipe) eventId: number): Promise<PublishedDocument[]> {
		return this.publishing.publishedForEvent(eventId)
	}
}

/** Event Admins post an event's documents (Golf Genius reports) to the library, published. */
@Controller("events/:eventId/documents")
@EventAdmin()
export class EventDocumentsController {
	constructor(
		@Inject(LibraryPublishingService) private readonly publishing: LibraryPublishingService,
	) {}

	/**
	 * Several files at once. Each is filed and published on its own, so one bad file doesn't stop
	 * the rest; the answer lists each file's outcome.
	 */
	@Post("files")
	@UseInterceptors(
		FilesInterceptor("files", MAX_FILES, { limits: { fileSize: LIBRARY_MAX_FILE_BYTES } }),
	)
	async upload(
		@Actor() actor: LibraryActor,
		@Param("eventId", ParseIntPipe) eventId: number,
		@UploadedFiles() files: UploadedLibraryFile[] | undefined,
	): Promise<EventDocumentUpload[]> {
		if (!files?.length) throw new BadRequestException("Choose at least one file")
		const results: EventDocumentUpload[] = []
		for (const file of files) {
			const input = uploadInput(file)
			try {
				results.push({
					filename: input.filename,
					document: await this.publishing.fileEventDocument(actor, eventId, input),
				})
			} catch (error) {
				results.push({
					filename: input.filename,
					error:
						error instanceof HttpException || error instanceof Error
							? error.message
							: String(error),
				})
			}
		}
		return results
	}
}
