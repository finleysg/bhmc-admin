import { and, eq, isNull } from "drizzle-orm"
import type { MySql2Database } from "drizzle-orm/mysql2"

import { Inject, Injectable, NotFoundException } from "@nestjs/common"
import { eventDocumentKind, libraryPreviewKind } from "@repo/domain/functions"
import type { DocumentTypeCode, LibraryDisposition, PublishedDocument } from "@repo/domain/types"

import { AuditService } from "../audit"
import { fromMysqlDatetime } from "../common"
import {
	DrizzleService,
	event,
	libraryFile,
	libraryFileVersion,
	libraryFolder,
	libraryPublication,
	toDbString,
} from "../database"
import { isDuplicateEntryError } from "../database/database-exception.filter"
import { PublicSiteService } from "../public-site"

import { eventFolderName } from "./event-documents"
import { LibraryRepository } from "./library.repository"
import { LibraryService, type LibraryActor, type UploadInput } from "./library.service"
import { LibraryStorageService } from "./library-storage.service"
import { nameKey } from "./names"

const EVENTS_FOLDER = "Events"
const PUBLIC_TAGS = ["documents"]

/**
 * Publishes library files to the public site (ADR 0007, amended). The bucket stays private: a
 * published file is reached through the API's public route, which redirects to a short-lived
 * signed link to its current version.
 */
@Injectable()
export class LibraryPublishingService {
	constructor(
		@Inject(DrizzleService) private readonly drizzle: DrizzleService,
		@Inject(LibraryService) private readonly library: LibraryService,
		@Inject(LibraryRepository) private readonly repository: LibraryRepository,
		@Inject(LibraryStorageService) private readonly storage: LibraryStorageService,
		@Inject(AuditService) private readonly audit: AuditService,
		@Inject(PublicSiteService) private readonly publicSite: PublicSiteService,
	) {}

	/**
	 * Files an event document (a Golf Genius tee sheet or flights report) in the library under
	 * Events / <season> / <event>, and publishes it. A file with the same name there gets a new
	 * version. Event Admins do this from the event's checklist without the Board role: the Events
	 * folders are unrestricted, so every board member sees them.
	 */
	async fileEventDocument(
		actor: LibraryActor,
		eventId: number,
		input: UploadInput,
	): Promise<PublishedDocument> {
		const [evt] = await this.drizzle.db
			.select({ name: event.name, season: event.season, startDate: event.startDate })
			.from(event)
			.where(eq(event.id, eventId))
		if (!evt) throw new NotFoundException(`Event ${eventId} not found`)

		const folderId = await this.ensureFolderPath(actor, [
			EVENTS_FOLDER,
			String(evt.season),
			eventFolderName(evt.startDate, evt.name),
		])
		const file = await this.library.upload(actor, folderId, input, { onConflict: "version" })
		const { documentType, title } = eventDocumentKind(file.name)
		await this.publish(actor, file.id, { eventId, documentType, title })
		return (await this.publishedForEvent(eventId)).find((d) => d.id === file.id)!
	}

	/** Publishes a file, or updates its publication. Audited. */
	private async publish(
		{ user, audit }: LibraryActor,
		fileId: number,
		values: { eventId: number | null; documentType: DocumentTypeCode; title: string },
	): Promise<void> {
		await this.drizzle.db.transaction(async (tx) => {
			const [before] = await tx
				.select()
				.from(libraryPublication)
				.where(eq(libraryPublication.fileId, fileId))
				.for("update")
			const publishedAt = toDbString(new Date())
			if (before) {
				await tx
					.update(libraryPublication)
					.set({ ...values, publishedById: user.id, publishedAt })
					.where(eq(libraryPublication.id, before.id))
			} else {
				await tx
					.insert(libraryPublication)
					.values({ fileId, ...values, publishedById: user.id, publishedAt })
			}
			await this.audit.record(tx, audit, {
				operation: "library.file.publish",
				entityType: "library_file",
				entityId: fileId,
				eventId: values.eventId ?? undefined,
				before: before
					? { documentType: before.documentType, title: before.title, eventId: before.eventId }
					: { published: false },
				after: values,
			})
		})
		await this.publicSite.revalidate(PUBLIC_TAGS)
	}

	/** The event's published library files, for the public event page. */
	async publishedForEvent(eventId: number): Promise<PublishedDocument[]> {
		const rows = await this.drizzle.db
			.select({
				id: libraryFile.id,
				title: libraryPublication.title,
				documentType: libraryPublication.documentType,
				// The current version's upload, not the file's last rename or move.
				updatedAt: libraryFileVersion.uploadedAt,
			})
			.from(libraryPublication)
			.innerJoin(libraryFile, eq(libraryFile.id, libraryPublication.fileId))
			.innerJoin(libraryFileVersion, eq(libraryFileVersion.id, libraryFile.currentVersionId))
			.where(and(eq(libraryPublication.eventId, eventId), isNull(libraryFile.deletedAt)))
			.orderBy(libraryPublication.documentType, libraryPublication.title)
		return rows.map((r) => ({
			id: r.id,
			title: r.title,
			documentType: r.documentType as DocumentTypeCode,
			updatedAt: fromMysqlDatetime(r.updatedAt),
		}))
	}

	/**
	 * A 5-minute link to a published file's current version, for anyone. Answers 404 for a file
	 * that isn't published or is in Trash. PDFs and images open inline unless `attachment`.
	 */
	async publicUrl(fileId: number, disposition: LibraryDisposition): Promise<string> {
		const db = this.drizzle.db
		const [row] = await db
			.select({ fileId: libraryPublication.fileId })
			.from(libraryPublication)
			.where(eq(libraryPublication.fileId, fileId))
		const file = row ? await this.repository.findFile(db, fileId) : undefined
		if (!file || file.deletedAt || file.currentVersionId === null) {
			throw new NotFoundException("Document not found")
		}
		const version = await this.repository.findVersionById(db, file.currentVersionId)
		if (!version) throw new NotFoundException("Document not found")
		const inline = disposition === "inline" && libraryPreviewKind(version.contentType) !== null
		return this.storage.signedUrl(
			version.storageKey,
			file.name,
			version.contentType,
			inline ? "inline" : "attachment",
		)
	}

	/** The live folder at this path from the root, creating what's missing (audited). */
	private async ensureFolderPath({ user, audit }: LibraryActor, names: string[]): Promise<number> {
		let parentId: number | null = null
		for (const name of names) {
			const found: number | undefined = await this.liveFolderId(this.drizzle.db, parentId, name)
			if (found !== undefined) {
				parentId = found
				continue
			}
			try {
				const parent: number | null = parentId
				parentId = await this.drizzle.db.transaction(async (tx) => {
					const id = await this.repository.insertFolder(tx, {
						name,
						parentId: parent,
						restricted: 0,
						createdById: user.id,
						createdAt: toDbString(new Date()),
					})
					await this.audit.record(tx, audit, {
						operation: "library.folder.create",
						entityType: "library_folder",
						entityId: id,
						before: {},
						after: { name, parentId: parent },
					})
					return id
				})
			} catch (error) {
				// Another upload created it first; use theirs.
				if (!isDuplicateEntryError(error)) throw error
				parentId = (await this.liveFolderId(this.drizzle.db, parentId, name))!
			}
		}
		return parentId!
	}

	private async liveFolderId(
		db: MySql2Database,
		parentId: number | null,
		name: string,
	): Promise<number | undefined> {
		const rows = await db
			.select({ id: libraryFolder.id, name: libraryFolder.name })
			.from(libraryFolder)
			.where(
				and(
					parentId === null ? isNull(libraryFolder.parentId) : eq(libraryFolder.parentId, parentId),
					isNull(libraryFolder.deletedAt),
				),
			)
		return rows.find((r) => nameKey(r.name) === nameKey(name))?.id
	}
}
