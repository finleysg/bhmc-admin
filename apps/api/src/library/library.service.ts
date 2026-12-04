import { createHash, randomUUID } from "node:crypto"

import type { MySql2Database } from "drizzle-orm/mysql2"

import {
	BadRequestException,
	ConflictException,
	ForbiddenException,
	Inject,
	Injectable,
	Logger,
	NotFoundException,
	PayloadTooLargeException,
} from "@nestjs/common"
import { hasAdminRole, libraryExtension, libraryPreviewKind } from "@repo/domain/functions"
import {
	ADMIN_ROLE_GROUPS,
	LIBRARY_MAX_BULK_FILES,
	LIBRARY_MAX_DEPTH,
	LIBRARY_MAX_FILE_BYTES,
	LIBRARY_RESTRICTABLE_ROLES,
	type AdminRole,
	type DjangoUser,
	type DocumentTypeCode,
	type LibraryBulkChange,
	type LibraryBulkResult,
	type LibraryDisposition,
	type LibraryFileDetail,
	type LibraryFileItem,
	type LibraryFileText,
	type LibraryFolderContents,
	type LibraryFolderNode,
	type LibrarySearchResult,
	type LibraryTagRef,
	type LibraryTagView,
	type LibraryTrashItem,
	type LibraryTree,
	type LibraryUploadConflictChoice,
} from "@repo/domain/types"

import { eq, inArray } from "drizzle-orm"

import { AuditService, type AuditContext } from "../audit"
import { DrizzleService, libraryFile, libraryPublication, toDbString } from "../database"
import { isDuplicateEntryError } from "../database/database-exception.filter"
import { PublicSiteService } from "../public-site"
import { extractText } from "./extract"
import { checkFileType } from "./file-types"
import { FolderTree, type TreeFolder } from "./folder-tree"
import { LibraryRepository, type FileItemRow } from "./library.repository"
import { LibraryStorageService } from "./library-storage.service"
import {
	invalidName,
	keepBothName,
	MAX_TAG_LENGTH,
	nameKey,
	normalizeName,
	normalizeTagNames,
} from "./names"

/** Who is acting: the user (for visibility) and the audit context (for writes). */
export interface LibraryActor {
	user: DjangoUser
	audit: AuditContext
}

export interface UploadInput {
	/** The name the file is saved under (the uploaded file's name). */
	filename: string
	data: Buffer
}

export interface UploadOptions {
	/** What to do when the folder already has a live file with this name. */
	onConflict?: LibraryUploadConflictChoice
	/** Dates the version (the import uses the source file's modified time). */
	uploadedAt?: Date
	/** Audit operation, e.g. "library.file.import". */
	operation?: string
	/** Resolve only after text extraction finishes (the import waits; uploads do not). */
	waitForText?: boolean
}

const FOLDER_NAME_MAX = 200
const FILE_NAME_MAX = 255
const SEARCH_LIMIT = 50
/** Characters of extracted text per fileText page. */
export const TEXT_PAGE_SIZE = 50_000

/** Board member who also holds Document Admin. Superusers hold every role. */
export function isDocumentAdmin(user: DjangoUser): boolean {
	return hasAdminRole(user, ["board"]) && hasAdminRole(user, ["document-admin"])
}

const notFound = (what: string) => new NotFoundException(`${what} not found`)

/**
 * The Document Library (ADR 0007). Every read goes through the caller's FolderTree, so
 * hidden items answer 404. Every write runs in one transaction with its audit entry.
 */
@Injectable()
export class LibraryService {
	private readonly logger = new Logger(LibraryService.name)
	/** Extraction runs one file at a time, so a burst of uploads can't exhaust memory. */
	private extractionQueue: Promise<void> = Promise.resolve()

	constructor(
		@Inject(DrizzleService) private readonly drizzle: DrizzleService,
		@Inject(LibraryRepository) private readonly repository: LibraryRepository,
		@Inject(LibraryStorageService) private readonly storage: LibraryStorageService,
		@Inject(AuditService) private readonly audit: AuditService,
		@Inject(PublicSiteService) private readonly publicSite: PublicSiteService,
	) {}

	/**
	 * Clears the public site's cached document listings when a write touched a published file
	 * (trashed, restored, or given a new version), so it neither links to a trashed file nor
	 * misses a restored one.
	 */
	private async refreshPublished(fileIds: number[]): Promise<void> {
		if (fileIds.length === 0) return
		const [published] = await this.drizzle.db
			.select({ fileId: libraryPublication.fileId })
			.from(libraryPublication)
			.where(inArray(libraryPublication.fileId, fileIds))
			.limit(1)
		if (published) await this.publicSite.revalidate(["documents"])
	}

	private async tree(user: DjangoUser, db?: MySql2Database): Promise<FolderTree> {
		const roles = (Object.keys(ADMIN_ROLE_GROUPS) as AdminRole[]).filter((role) =>
			hasAdminRole(user, [role]),
		)
		return new FolderTree(await this.repository.liveTree(db), roles, isDocumentAdmin(user))
	}

	private requireAdmin(user: DjangoUser): void {
		if (!isDocumentAdmin(user)) {
			throw new ForbiddenException("Only document admins (Board and Document Admin) can do this")
		}
	}

	/**
	 * Runs a write in a transaction. The database's live-name indexes back up the name checks,
	 * so a concurrent write that takes the same name answers 409 rather than committing twice.
	 */
	private async transaction<T>(fn: (tx: MySql2Database) => Promise<T>): Promise<T> {
		try {
			return await this.drizzle.db.transaction(fn)
		} catch (error) {
			if (isDuplicateEntryError(error)) {
				throw new ConflictException("That name is already taken in this folder")
			}
			throw error
		}
	}

	// ── Reading ──────────────────────────────────────────────────────────

	async folders(user: DjangoUser): Promise<LibraryTree> {
		const tree = await this.tree(user)
		return {
			folders: [...tree.byId.values()].filter((f) => tree.visible.has(f.id)).map(toNode),
			isDocumentAdmin: tree.isDocumentAdmin,
		}
	}

	async contents(user: DjangoUser, folderId: number | null): Promise<LibraryFolderContents> {
		const tree = await this.tree(user)
		if (!tree.canSee(folderId)) throw notFound("Folder")
		const folder = folderId === null ? null : tree.byId.get(folderId)!
		const files = await this.repository.filesInFolder(folderId)
		return {
			folder: folder && {
				...toNode(folder),
				roles: tree.isDocumentAdmin ? folder.roles : null,
			},
			path: pathOf(tree, folderId),
			folders: [...tree.byId.values()]
				.filter((f) => f.parentId === folderId && tree.visible.has(f.id))
				.map(toNode),
			files: await this.withTags(files),
		}
	}

	async file(user: DjangoUser, fileId: number): Promise<LibraryFileDetail> {
		const tree = await this.tree(user)
		const [row] = await this.repository.fileItemsByIds([fileId])
		if (!row || !tree.canSee(row.folderId)) throw notFound("File")
		const [[item], versions] = await Promise.all([
			this.withTags([row]),
			this.repository.versionItems(fileId),
		])
		return {
			...item,
			path: pathOf(tree, row.folderId),
			preview: libraryPreviewKind(row.contentType),
			createdAt: row.createdAt,
			createdBy: row.createdBy,
			versions,
		}
	}

	/** The current version's extracted text, from `offset`, at most TEXT_PAGE_SIZE characters. */
	async fileText(user: DjangoUser, fileId: number, offset = 0): Promise<LibraryFileText> {
		if (!Number.isInteger(offset) || offset < 0) {
			throw new BadRequestException("offset must be a whole number of characters")
		}
		const tree = await this.tree(user)
		const file = await this.repository.findFile(this.drizzle.db, fileId)
		if (!file || file.deletedAt || !tree.canSee(file.folderId)) throw notFound("File")
		const body =
			file.currentVersionId === null
				? undefined
				: await this.repository.findText(this.drizzle.db, file.currentVersionId)
		const text = body === undefined ? null : body.slice(offset, offset + TEXT_PAGE_SIZE)
		return {
			fileId,
			name: file.name,
			version: await this.currentVersionNumber(file.currentVersionId),
			offset,
			totalLength: body?.length ?? 0,
			text,
			truncated: body !== undefined && offset + TEXT_PAGE_SIZE < body.length,
		}
	}

	/** A 5-minute link to one version. Only PDFs and images are ever served inline. */
	async versionUrl(
		user: DjangoUser,
		fileId: number,
		version: number,
		disposition: LibraryDisposition,
	): Promise<{ url: string }> {
		const tree = await this.tree(user)
		const file = await this.repository.findFile(this.drizzle.db, fileId)
		if (!file || file.deletedAt || !tree.canSee(file.folderId)) throw notFound("File")
		const row = await this.repository.findVersion(this.drizzle.db, fileId, version)
		if (!row) throw notFound("Version")
		const inline = disposition === "inline" && libraryPreviewKind(row.contentType) !== null
		const filename =
			version === (await this.currentVersionNumber(file.currentVersionId))
				? file.name
				: versionedName(file.name, version)
		const url = await this.storage.signedUrl(
			row.storageKey,
			filename,
			row.contentType,
			inline ? "inline" : "attachment",
		)
		return { url }
	}

	async search(
		user: DjangoUser,
		query: string | undefined,
		tag: string | undefined,
	): Promise<LibrarySearchResult[]> {
		const q = normalizeName(query ?? "")
		const t = normalizeName(tag ?? "")
		if (!q && !t) return []
		const tree = await this.tree(user)
		// Visibility is part of the query, so hidden matches never use up the limit.
		const hits = await this.repository.search(q || null, t || null, [...tree.visible], SEARCH_LIMIT)
		const items = new Map(
			(await this.withTags(await this.repository.fileItemsByIds(hits.map((h) => h.fileId)))).map(
				(i) => [i.id, i],
			),
		)
		return hits
			.filter((h) => items.has(h.fileId))
			.map((h) => ({
				file: items.get(h.fileId)!,
				path: pathOf(tree, h.folderId),
				snippet: h.snippet ? normalizeName(h.snippet) : null,
			}))
	}

	async tags(user: DjangoUser): Promise<LibraryTagView[]> {
		const tree = await this.tree(user)
		return (await this.repository.tagsWithFiles()).map(({ files, ...tag }) => ({
			...tag,
			fileCount: files.filter((f) => tree.canSee(f.folderId)).length,
		}))
	}

	async trash(user: DjangoUser): Promise<LibraryTrashItem[]> {
		this.requireAdmin(user)
		const folders = new Map((await this.repository.allFolders()).map((f) => [f.id, f]))
		const location = (parentId: number | null): string => {
			const names: string[] = []
			for (let id = parentId; id !== null && names.length <= LIBRARY_MAX_DEPTH;) {
				const folder = folders.get(id)
				if (!folder) break
				names.unshift(folder.name)
				id = folder.parentId
			}
			return names.join(" / ")
		}
		return (
			(await this.repository.trashRows())
				// A deleted folder stands for everything deleted with it.
				.filter((row) => {
					const parent = row.parentId === null ? undefined : folders.get(row.parentId)
					return parent?.deletedBatchId !== row.deletedBatchId
				})
				.map((row) => ({
					type: row.type,
					id: row.id,
					name: row.name,
					location: location(row.parentId),
					parentInTrash: row.parentId !== null && folders.get(row.parentId)?.deletedAt != null,
					deletedAt: row.deletedAt,
					deletedBy: row.deletedBy,
				}))
		)
	}

	// ── Folders ──────────────────────────────────────────────────────────

	async createFolder(
		{ user, audit }: LibraryActor,
		input: { name?: unknown; parentId?: unknown },
	): Promise<LibraryFolderNode> {
		this.requireAdmin(user)
		const name = folderName(input.name)
		const parentId = optionalId(input.parentId, "parentId") ?? null
		return this.transaction(async (tx) => {
			if (parentId !== null) await this.repository.lockFolder(tx, parentId)
			const tree = await this.tree(user, tx)
			if (!tree.canSee(parentId)) throw notFound("Folder")
			if (tree.depth(parentId) + 1 > LIBRARY_MAX_DEPTH) {
				throw new BadRequestException(`Folders can be at most ${LIBRARY_MAX_DEPTH} levels deep`)
			}
			await this.assertFolderNameFree(tx, parentId, name)
			const id = await this.repository.insertFolder(tx, {
				name,
				parentId,
				restricted: 0,
				createdById: user.id,
				createdAt: now(),
			})
			await this.audit.record(tx, audit, {
				operation: "library.folder.create",
				entityType: "library_folder",
				entityId: id,
				before: {},
				after: { name, parentId },
			})
			return { id, name, parentId, restricted: false }
		})
	}

	async updateFolder(
		{ user, audit }: LibraryActor,
		folderId: number,
		input: { name?: unknown; parentId?: unknown },
	): Promise<LibraryFolderNode> {
		this.requireAdmin(user)
		const newName = input.name === undefined ? undefined : folderName(input.name)
		const newParentId = optionalId(input.parentId, "parentId")
		return this.transaction(async (tx) => {
			const folder = await this.repository.lockFolder(tx, folderId)
			if (!folder || folder.deletedAt) throw notFound("Folder")
			const tree = await this.tree(user, tx)
			const name = newName ?? folder.name
			const parentId = newParentId === undefined ? folder.parentId : newParentId
			if (parentId !== folder.parentId) this.assertFolderCanMove(tree, folderId, parentId)
			if (name !== folder.name || parentId !== folder.parentId) {
				await this.assertFolderNameFree(tx, parentId, name, folderId)
			}
			await this.repository.updateFolders(tx, [folderId], { name, parentId })
			await this.audit.record(tx, audit, {
				operation: parentId !== folder.parentId ? "library.folder.move" : "library.folder.rename",
				entityType: "library_folder",
				entityId: folderId,
				before: { name: folder.name, parentId: folder.parentId },
				after: { name, parentId },
			})
			return { id: folderId, name, parentId, restricted: folder.restricted === 1 }
		})
	}

	/** Sends the folder and its whole live subtree to Trash as one batch. */
	async deleteFolder({ user, audit }: LibraryActor, folderId: number): Promise<void> {
		this.requireAdmin(user)
		const trashed = await this.transaction(async (tx) => {
			const folder = await this.repository.lockFolder(tx, folderId)
			if (!folder || folder.deletedAt) throw notFound("Folder")
			const tree = await this.tree(user, tx)
			const folderIds = tree.subtree(folderId)
			const fileIds = await this.repository.liveFileIdsInFolders(tx, folderIds)
			const deletedBatchId = randomUUID()
			const deletedAt = now()
			await this.repository.trash(tx, folderIds, fileIds, {
				deletedAt,
				deletedById: user.id,
				deletedBatchId,
			})
			await this.audit.record(tx, audit, {
				operation: "library.folder.delete",
				entityType: "library_folder",
				entityId: folderId,
				before: { deletedAt: null },
				after: { deletedAt, deletedBatchId, folderIds, fileIds },
			})
			return fileIds
		})
		await this.refreshPublished(trashed)
	}

	/**
	 * Restricts a folder (and everything below it) to board members holding one of the chosen
	 * roles, or lifts it. Document admins always see it.
	 */
	async setAccess(
		{ user, audit }: LibraryActor,
		folderId: number,
		input: { restricted?: unknown; roles?: unknown },
	): Promise<LibraryFolderNode> {
		this.requireAdmin(user)
		if (typeof input.restricted !== "boolean") {
			throw new BadRequestException("restricted must be true or false")
		}
		const restricted = input.restricted
		const requested = input.roles ?? []
		if (
			!Array.isArray(requested) ||
			!requested.every((r) => LIBRARY_RESTRICTABLE_ROLES.includes(r as AdminRole))
		) {
			throw new BadRequestException(
				`roles must be a list of: ${LIBRARY_RESTRICTABLE_ROLES.join(", ")}`,
			)
		}
		const roles = restricted ? [...new Set(requested as AdminRole[])].sort() : []

		return this.transaction(async (tx) => {
			const folder = await this.repository.lockFolder(tx, folderId)
			if (!folder || folder.deletedAt) throw notFound("Folder")
			const before = {
				restricted: folder.restricted === 1,
				roles: await this.repository.folderRoles(tx, folderId),
			}
			await this.repository.updateFolders(tx, [folderId], { restricted: restricted ? 1 : 0 })
			await this.repository.setFolderRoles(tx, folderId, roles)
			await this.audit.record(tx, audit, {
				operation: "library.folder.access",
				entityType: "library_folder",
				entityId: folderId,
				before,
				after: { restricted, roles },
			})
			return { id: folderId, name: folder.name, parentId: folder.parentId, restricted }
		})
	}

	// ── Files ────────────────────────────────────────────────────────────

	/**
	 * Uploads a file into a folder. Checks access, size and type first, then stores the object,
	 * then writes the rows and audit entry in one transaction. Text extraction follows the commit.
	 * An object left behind by a failed transaction is harmless.
	 */
	async upload(
		{ user, audit }: LibraryActor,
		folderId: number | null,
		input: UploadInput,
		options: UploadOptions = {},
	): Promise<LibraryFileItem> {
		const filename = normalizeName(input.filename)
		const nameError = invalidName(filename, FILE_NAME_MAX)
		if (nameError) throw new BadRequestException(nameError)
		const type = this.checkUpload(filename, input.data)
		if (!(await this.tree(user)).canSee(folderId)) throw notFound("Folder")

		// Answer a name conflict before storing anything.
		const existing = await this.liveFileNamed(this.drizzle.db, folderId, filename)
		if (existing && !options.onConflict) {
			throw new ConflictException({
				message: `${existing.name} already exists in this folder`,
				conflict: { fileId: existing.id, name: existing.name },
			})
		}

		const stored = await this.store(input.data, type.contentType)
		const at = toDbString(options.uploadedAt ?? new Date())
		const { fileId, versionId } = await this.transaction(async (tx) => {
			if (folderId !== null) {
				const folder = await this.repository.lockFolder(tx, folderId)
				if (!folder || folder.deletedAt) throw notFound("Folder")
			}
			const taken = await this.repository.liveFilesIn(tx, folderId)
			const same = taken.find((f) => nameKey(f.name) === nameKey(filename))
			if (same && options.onConflict === "version") {
				await this.repository.lockFile(tx, same.id)
				const versionId = await this.insertVersion(tx, audit, same, filename, stored, at, user.id)
				return { fileId: same.id, versionId }
			}
			if (same && !options.onConflict) {
				throw new ConflictException({
					message: `${same.name} already exists in this folder`,
					conflict: { fileId: same.id, name: same.name },
				})
			}
			const name = same
				? keepBothName(
						filename,
						taken.map((f) => f.name),
						FILE_NAME_MAX,
					)
				: filename
			const fileId = await this.repository.insertFile(tx, {
				folderId,
				name,
				createdById: user.id,
				createdAt: at,
				updatedById: user.id,
				updatedAt: at,
			})
			const versionId = await this.repository.insertVersion(tx, {
				fileId,
				version: 1,
				...stored,
				originalFilename: filename,
				uploadedById: user.id,
				uploadedAt: at,
			})
			await this.repository.updateFile(tx, fileId, { currentVersionId: versionId })
			await this.audit.record(tx, audit, {
				operation: options.operation ?? "library.file.upload",
				entityType: "library_file",
				entityId: fileId,
				before: {},
				after: { name, folderId, version: 1, size: stored.size, sha256: stored.sha256 },
			})
			return { fileId, versionId }
		})

		const extraction = this.indexText(versionId, input.data, type.ext)
		if (options.waitForText) await extraction
		await this.refreshPublished([fileId])
		return this.item(fileId)
	}

	/** Adds a new version to a file. The upload must be the same type as the file. */
	async addVersion(
		{ user, audit }: LibraryActor,
		fileId: number,
		input: UploadInput,
	): Promise<LibraryFileItem> {
		const filename = normalizeName(input.filename)
		const type = this.checkUpload(filename, input.data)
		const tree = await this.tree(user)
		const file = await this.repository.findFile(this.drizzle.db, fileId)
		if (!file || file.deletedAt || !tree.canSee(file.folderId)) throw notFound("File")
		if (libraryExtension(file.name) !== type.ext) {
			throw new BadRequestException(
				`A new version of ${file.name} must also be a .${libraryExtension(file.name)} file`,
			)
		}
		const stored = await this.store(input.data, type.contentType)
		const versionId = await this.transaction(async (tx) => {
			const locked = await this.repository.lockFile(tx, fileId)
			if (!locked || locked.deletedAt) throw notFound("File")
			return this.insertVersion(tx, audit, locked, filename, stored, now(), user.id)
		})
		void this.indexText(versionId, input.data, type.ext)
		await this.refreshPublished([fileId])
		return this.item(fileId)
	}

	async updateFile(
		{ user, audit }: LibraryActor,
		fileId: number,
		input: { name?: unknown; folderId?: unknown },
	): Promise<LibraryFileItem> {
		this.requireAdmin(user)
		const newName = input.name === undefined ? undefined : fileName(input.name)
		const newFolderId = optionalId(input.folderId, "folderId")
		await this.transaction(async (tx) => {
			const file = await this.repository.lockFile(tx, fileId)
			if (!file || file.deletedAt) throw notFound("File")
			const name = newName ?? file.name
			const ext = libraryExtension(file.name)
			if (libraryExtension(name) !== ext) {
				throw new BadRequestException(`Keep the .${ext} extension when renaming ${file.name}`)
			}
			const folderId = newFolderId === undefined ? file.folderId : newFolderId
			if (folderId !== file.folderId) {
				if (folderId !== null) await this.repository.lockFolder(tx, folderId)
				if (!(await this.tree(user, tx)).canSee(folderId)) throw notFound("Folder")
			}
			await this.assertFileNameFree(tx, folderId, name, fileId)
			await this.repository.updateFile(tx, fileId, {
				name,
				folderId,
				updatedById: user.id,
				updatedAt: now(),
			})
			await this.audit.record(tx, audit, {
				operation: folderId !== file.folderId ? "library.file.move" : "library.file.rename",
				entityType: "library_file",
				entityId: fileId,
				before: { name: file.name, folderId: file.folderId },
				after: { name, folderId },
			})
		})
		return this.item(fileId)
	}

	async deleteFile({ user, audit }: LibraryActor, fileId: number): Promise<void> {
		this.requireAdmin(user)
		await this.transaction(async (tx) => {
			const file = await this.repository.lockFile(tx, fileId)
			if (!file || file.deletedAt) throw notFound("File")
			const deletedAt = now()
			const deletedBatchId = randomUUID()
			await this.repository.trash(tx, [], [fileId], {
				deletedAt,
				deletedById: user.id,
				deletedBatchId,
			})
			await this.audit.record(tx, audit, {
				operation: "library.file.delete",
				entityType: "library_file",
				entityId: fileId,
				before: { deletedAt: null },
				after: { deletedAt, deletedBatchId },
			})
		})
		await this.refreshPublished([fileId])
	}

	/** Makes an earlier version current again by adding a new version with its contents. */
	async restoreVersion(
		{ user, audit }: LibraryActor,
		fileId: number,
		version: number,
	): Promise<LibraryFileItem> {
		this.requireAdmin(user)
		const pendingText = await this.transaction(async (tx) => {
			const file = await this.repository.lockFile(tx, fileId)
			if (!file || file.deletedAt) throw notFound("File")
			const source = await this.repository.findVersion(tx, fileId, version)
			if (!source) throw notFound("Version")
			const next = (await this.repository.latestVersionNumber(tx, fileId)) + 1
			const at = now()
			const versionId = await this.repository.insertVersion(tx, {
				fileId,
				version: next,
				storageKey: source.storageKey,
				originalFilename: source.originalFilename,
				contentType: source.contentType,
				size: source.size,
				sha256: source.sha256,
				uploadedById: user.id,
				uploadedAt: at,
				restoredFromVersionId: source.id,
			})
			const text = await this.repository.findText(tx, source.id)
			if (text !== undefined) await this.repository.saveText(tx, versionId, text)
			await this.repository.updateFile(tx, fileId, {
				currentVersionId: versionId,
				updatedById: user.id,
				updatedAt: at,
			})
			await this.audit.record(tx, audit, {
				operation: "library.file.restore-version",
				entityType: "library_file",
				entityId: fileId,
				before: { version: next - 1 },
				after: { version: next, restoredFromVersion: version },
			})
			// The source's text may still be queued for extraction; copy it once that finishes.
			return text === undefined ? { from: source.id, to: versionId } : null
		})
		if (pendingText) void this.copyTextWhenIndexed(pendingText.from, pendingText.to)
		await this.refreshPublished([fileId])
		return this.item(fileId)
	}

	/** Replaces a file's tags, creating tags that don't exist yet. */
	async setFileTags(
		{ user, audit }: LibraryActor,
		fileId: number,
		input: { names?: unknown },
	): Promise<LibraryTagRef[]> {
		if (!Array.isArray(input.names) || input.names.some((n) => typeof n !== "string")) {
			throw new BadRequestException("names must be a list of tag names")
		}
		const names = normalizeTagNames(input.names as string[])
		const tooLong = names.find((n) => n.length > MAX_TAG_LENGTH)
		if (tooLong) {
			throw new BadRequestException(`Tags can be at most ${MAX_TAG_LENGTH} characters`)
		}
		const tree = await this.tree(user)
		return this.transaction(async (tx) => {
			const file = await this.repository.lockFile(tx, fileId)
			if (!file || file.deletedAt || !tree.canSee(file.folderId)) throw notFound("File")
			const before = await this.repository.lockFileTagNames(tx, fileId)
			const tags = await this.repository.findOrCreateTags(tx, names, user.id, now())
			await this.repository.replaceFileTags(
				tx,
				fileId,
				tags.map((t) => t.id),
			)
			const after = tags.map((t) => t.name).sort((a, b) => a.localeCompare(b))
			await this.audit.record(tx, audit, {
				operation: "library.file.tags",
				entityType: "library_file",
				entityId: fileId,
				before: { tags: [...before].sort((a, b) => a.localeCompare(b)) },
				after: { tags: after },
			})
			return tags.sort((a, b) => a.name.localeCompare(b.name))
		})
	}

	// ── Bulk file changes ────────────────────────────────────────────────
	// Each checks every file before changing any, so a request applies to all of them or none.
	// With dryRun, every check runs and the changes are listed, but nothing is written.

	/** Moves files into one folder. Files already there are left as they are. */
	async moveFiles(
		{ user, audit }: LibraryActor,
		input: { fileIds?: unknown; folderId?: unknown; dryRun?: unknown },
	): Promise<LibraryBulkResult> {
		this.requireAdmin(user)
		const fileIds = bulkFileIds(input.fileIds)
		const folderId = optionalId(input.folderId, "folderId")
		if (folderId === undefined) throw new BadRequestException("folderId must be an id or null")
		const dryRun = input.dryRun === true
		return this.transaction(async (tx) => {
			if (folderId !== null) await this.repository.lockFolder(tx, folderId)
			const tree = await this.tree(user, tx)
			if (!tree.canSee(folderId)) throw notFound("Folder")
			const files = await this.lockLiveFiles(tx, fileIds, tree)
			const moving = files.filter((f) => f.folderId !== folderId)

			const taken = new Map(
				(await this.repository.liveFilesIn(tx, folderId)).map((f) => [nameKey(f.name), f.name]),
			)
			const clashes: string[] = []
			for (const file of moving) {
				if (taken.has(nameKey(file.name))) clashes.push(file.name)
				else taken.set(nameKey(file.name), file.name)
			}
			if (clashes.length > 0) {
				throw new ConflictException(
					`That folder already has files named ${clashes.join(", ")}. Nothing was moved.`,
				)
			}

			const changes = moving.map((f) => ({
				fileId: f.id,
				name: f.name,
				before: { folderId: f.folderId },
				after: { folderId },
			}))
			if (dryRun) return { dryRun, count: changes.length, changes }
			const at = now()
			for (const file of moving) {
				await this.repository.updateFile(tx, file.id, {
					folderId,
					updatedById: user.id,
					updatedAt: at,
				})
				await this.audit.record(tx, audit, {
					operation: "library.file.move",
					entityType: "library_file",
					entityId: file.id,
					before: { name: file.name, folderId: file.folderId },
					after: { name: file.name, folderId },
				})
			}
			return { dryRun, count: changes.length, changes }
		})
	}

	/** Moves files to Trash. Each is its own Trash entry, restored on its own. */
	async deleteFiles(
		{ user, audit }: LibraryActor,
		input: { fileIds?: unknown; dryRun?: unknown },
	): Promise<LibraryBulkResult> {
		this.requireAdmin(user)
		const fileIds = bulkFileIds(input.fileIds)
		const dryRun = input.dryRun === true
		const result = await this.transaction(async (tx) => {
			const files = await this.lockLiveFiles(tx, fileIds, await this.tree(user, tx))
			const changes = files.map((f) => ({
				fileId: f.id,
				name: f.name,
				before: { folderId: f.folderId, inTrash: false },
				after: { folderId: f.folderId, inTrash: true },
			}))
			if (dryRun) return { dryRun, count: changes.length, changes }
			const deletedAt = now()
			for (const file of files) {
				const deletedBatchId = randomUUID()
				await this.repository.trash(tx, [], [file.id], {
					deletedAt,
					deletedById: user.id,
					deletedBatchId,
				})
				await this.audit.record(tx, audit, {
					operation: "library.file.delete",
					entityType: "library_file",
					entityId: file.id,
					before: { deletedAt: null },
					after: { deletedAt, deletedBatchId },
				})
			}
			return { dryRun, count: changes.length, changes }
		})
		if (!dryRun) await this.refreshPublished(result.changes.map((c) => c.fileId))
		return result
	}

	/** Adds and removes tags on files, keeping their other tags. Counts the files that changed. */
	async updateFilesTags(
		{ user, audit }: LibraryActor,
		input: { fileIds?: unknown; add?: unknown; remove?: unknown; dryRun?: unknown },
	): Promise<LibraryBulkResult> {
		const fileIds = bulkFileIds(input.fileIds)
		const requested = tagNameList(input.add ?? [], "add")
		const remove = new Set(tagNameList(input.remove ?? [], "remove").map(nameKey))
		if (requested.length === 0 && remove.size === 0) {
			throw new BadRequestException("Give tags to add or remove")
		}
		if (requested.some((n) => remove.has(nameKey(n)))) {
			throw new BadRequestException("A tag cannot be both added and removed")
		}
		const dryRun = input.dryRun === true
		const byName = (a: string, b: string) => a.localeCompare(b)
		return this.transaction(async (tx) => {
			const files = await this.lockLiveFiles(tx, fileIds, await this.tree(user, tx))
			// Existing tags keep their spelling; a dry run looks them up rather than creating any.
			const add = dryRun
				? await this.repository.spellTagNames(tx, requested)
				: (await this.repository.findOrCreateTags(tx, requested, user.id, now())).map((t) => t.name)
			const changes: LibraryBulkChange[] = []
			for (const file of files) {
				const before = (await this.repository.lockFileTagNames(tx, file.id)).sort(byName)
				const after = normalizeTagNames([...before, ...add])
					.filter((n) => !remove.has(nameKey(n)))
					.sort(byName)
				const beforeKeys = new Set(before.map(nameKey))
				if (after.length === before.length && after.every((n) => beforeKeys.has(nameKey(n)))) {
					continue
				}
				changes.push({
					fileId: file.id,
					name: file.name,
					before: { tags: before },
					after: { tags: after },
				})
			}
			if (dryRun) return { dryRun, count: changes.length, changes }
			for (const change of changes) {
				const tags = await this.repository.findOrCreateTags(
					tx,
					change.after.tags ?? [],
					user.id,
					now(),
				)
				await this.repository.replaceFileTags(
					tx,
					change.fileId,
					tags.map((t) => t.id),
				)
				await this.audit.record(tx, audit, {
					operation: "library.file.tags",
					entityType: "library_file",
					entityId: change.fileId,
					before: { tags: change.before.tags },
					after: { tags: change.after.tags },
				})
			}
			return { dryRun, count: changes.length, changes }
		})
	}

	/** Locks the files in id order (so concurrent bulk requests can't deadlock); 404 if any is gone or hidden. */
	private async lockLiveFiles(tx: MySql2Database, fileIds: number[], tree: FolderTree) {
		const files = []
		for (const id of [...fileIds].sort((a, b) => a - b)) {
			const file = await this.repository.lockFile(tx, id)
			if (!file || file.deletedAt || !tree.canSee(file.folderId)) {
				throw new NotFoundException(`File ${id} not found. Nothing was changed.`)
			}
			files.push(file)
		}
		return files
	}

	// ── Tags ─────────────────────────────────────────────────────────────

	async renameTag(
		{ user, audit }: LibraryActor,
		tagId: number,
		input: { name?: unknown },
	): Promise<LibraryTagRef> {
		this.requireAdmin(user)
		const name = normalizeName(typeof input.name === "string" ? input.name : "")
		if (!name) throw new BadRequestException("Enter a tag name")
		if (name.length > MAX_TAG_LENGTH) {
			throw new BadRequestException(`Tags can be at most ${MAX_TAG_LENGTH} characters`)
		}
		return this.transaction(async (tx) => {
			const tag = await this.repository.lockTag(tx, tagId)
			if (!tag) throw notFound("Tag")
			const other = await this.repository.findTagByName(tx, name)
			if (other && other.id !== tagId) {
				throw new ConflictException(
					`A tag named ${other.name} already exists. Merge into it instead.`,
				)
			}
			await this.repository.renameTag(tx, tagId, name)
			await this.audit.record(tx, audit, {
				operation: "library.tag.rename",
				entityType: "library_tag",
				entityId: tagId,
				before: { name: tag.name },
				after: { name },
			})
			return { id: tagId, name }
		})
	}

	/** Moves a tag's files to another tag and deletes it. */
	async mergeTag(
		{ user, audit }: LibraryActor,
		tagId: number,
		input: { intoId?: unknown },
	): Promise<void> {
		this.requireAdmin(user)
		const intoId = optionalId(input.intoId, "intoId")
		if (intoId == null) throw new BadRequestException("intoId is required")
		if (intoId === tagId) throw new BadRequestException("A tag cannot be merged into itself")
		await this.transaction(async (tx) => {
			const tag = await this.repository.lockTag(tx, tagId)
			const into = await this.repository.lockTag(tx, intoId)
			if (!tag || !into) throw notFound("Tag")
			const fileIds = await this.repository.tagFileIds(tx, tagId)
			await this.repository.mergeTag(tx, tagId, intoId)
			await this.audit.record(tx, audit, {
				operation: "library.tag.merge",
				entityType: "library_tag",
				entityId: tagId,
				before: { name: tag.name, fileIds },
				after: { name: null, mergedInto: { id: into.id, name: into.name } },
			})
		})
	}

	async deleteTag({ user, audit }: LibraryActor, tagId: number): Promise<void> {
		this.requireAdmin(user)
		await this.transaction(async (tx) => {
			const tag = await this.repository.lockTag(tx, tagId)
			if (!tag) throw notFound("Tag")
			const fileIds = await this.repository.tagFileIds(tx, tagId)
			await this.repository.deleteTag(tx, tagId)
			await this.audit.record(tx, audit, {
				operation: "library.tag.delete",
				entityType: "library_tag",
				entityId: tagId,
				before: { name: tag.name, fileIds },
				after: { name: null, fileIds: [] },
			})
		})
	}

	// ── Trash ────────────────────────────────────────────────────────────

	/**
	 * Restores a deleted folder (with everything deleted alongside it) or file. If its parent
	 * folder is still in Trash, it goes to `folderId`, or the root when none is given.
	 */
	async restore(
		{ user, audit }: LibraryActor,
		type: string,
		id: number,
		input: { folderId?: unknown },
	): Promise<void> {
		this.requireAdmin(user)
		if (type !== "folder" && type !== "file") throw notFound("Trash item")
		const chosen = optionalId(input.folderId, "folderId")
		const restoredFileIds = await this.transaction(async (tx) => {
			const item =
				type === "folder"
					? await this.repository.lockFolder(tx, id)
					: await this.repository.lockFile(tx, id)
			if (!item?.deletedAt || !item.deletedBatchId) throw notFound("Trash item")
			const formerParent = "parentId" in item ? item.parentId : item.folderId
			// An item deleted along with its folder comes back only with that folder.
			const parent =
				formerParent === null ? undefined : await this.repository.lockFolder(tx, formerParent)
			if (parent?.deletedBatchId === item.deletedBatchId) {
				throw new BadRequestException(
					`${item.name} was deleted with its folder ${parent.name}. Restore that folder instead.`,
				)
			}
			// The files coming back with it, to refresh public listings if any is published.
			const batchFiles = await tx
				.select({ id: libraryFile.id })
				.from(libraryFile)
				.where(eq(libraryFile.deletedBatchId, item.deletedBatchId))
			const tree = await this.tree(user, tx)
			const parentLive = formerParent === null || tree.byId.has(formerParent)
			const destination = parentLive ? formerParent : (chosen ?? null)
			if (!tree.canSee(destination)) throw notFound("Folder")

			if (type === "folder") {
				const batch = await this.repository.foldersInBatch(tx, item.deletedBatchId)
				const restored = new FolderTree(
					[
						...tree.byId.values(),
						...batch.map((f) => ({
							id: f.id,
							name: f.name,
							parentId: f.id === id ? destination : f.parentId,
							restricted: false,
							roles: [],
						})),
					],
					[],
					true,
				)
				if (restored.depth(id) + restored.height(id) - 1 > LIBRARY_MAX_DEPTH) {
					throw new BadRequestException(
						`Restoring there would nest folders more than ${LIBRARY_MAX_DEPTH} levels deep`,
					)
				}
				await this.assertFolderNameFree(tx, destination, item.name)
				await this.repository.untrashBatch(tx, item.deletedBatchId)
				if (destination !== formerParent) {
					await this.repository.updateFolders(tx, [id], { parentId: destination })
				}
			} else {
				await this.assertFileNameFree(tx, destination, item.name)
				await this.repository.untrashBatch(tx, item.deletedBatchId)
				if (destination !== formerParent) {
					await this.repository.updateFile(tx, id, { folderId: destination })
				}
			}
			const parentKey = type === "folder" ? "parentId" : "folderId"
			await this.audit.record(tx, audit, {
				operation: `library.${type}.restore`,
				entityType: `library_${type}`,
				entityId: id,
				before: { deletedAt: item.deletedAt, [parentKey]: formerParent },
				after: { deletedAt: null, [parentKey]: destination },
			})
			return batchFiles.map((f) => f.id)
		})
		await this.refreshPublished(restoredFileIds)
	}

	// ── Helpers ──────────────────────────────────────────────────────────

	/** The size and type checks every upload passes before anything is stored. */
	private checkUpload(filename: string, data: Buffer) {
		if (data.length > LIBRARY_MAX_FILE_BYTES) {
			throw new PayloadTooLargeException(`${filename} is larger than 50 MB`)
		}
		const checked = checkFileType(filename, data)
		if (!checked.ok) throw new BadRequestException(checked.reason)
		return checked.type
	}

	private async store(data: Buffer, contentType: string) {
		const storageKey = `library/${randomUUID()}`
		await this.storage.put(storageKey, data, contentType)
		return {
			storageKey,
			contentType,
			size: data.length,
			sha256: createHash("sha256").update(data).digest("hex"),
		}
	}

	private async insertVersion(
		tx: MySql2Database,
		audit: AuditContext,
		file: { id: number; name: string },
		filename: string,
		stored: { storageKey: string; contentType: string; size: number; sha256: string },
		at: string,
		userId: number,
	): Promise<number> {
		const version = (await this.repository.latestVersionNumber(tx, file.id)) + 1
		const versionId = await this.repository.insertVersion(tx, {
			fileId: file.id,
			version,
			...stored,
			originalFilename: filename,
			uploadedById: userId,
			uploadedAt: at,
		})
		await this.repository.updateFile(tx, file.id, {
			currentVersionId: versionId,
			updatedById: userId,
			updatedAt: at,
		})
		await this.audit.record(tx, audit, {
			operation: "library.file.version",
			entityType: "library_file",
			entityId: file.id,
			before: { version: version - 1 },
			after: { version, size: stored.size, sha256: stored.sha256 },
		})
		return versionId
	}

	/**
	 * Extracts and saves the version's text after its upload has committed. A failure is
	 * logged and the file still matches by name.
	 */
	private indexText(versionId: number, data: Buffer, ext: string): Promise<void> {
		const run = async () => {
			try {
				const text = await extractText(data, ext)
				if (text) await this.repository.saveText(this.drizzle.db, versionId, text)
			} catch (error) {
				this.logger.warn(`Text extraction failed for version ${versionId}: ${String(error)}`)
			}
		}
		this.extractionQueue = this.extractionQueue.then(run)
		return this.extractionQueue
	}

	/** Copies a version's text to a restored version, after any extraction already queued. */
	private copyTextWhenIndexed(fromVersionId: number, toVersionId: number): Promise<void> {
		this.extractionQueue = this.extractionQueue.then(async () => {
			try {
				const text = await this.repository.findText(this.drizzle.db, fromVersionId)
				if (text !== undefined) await this.repository.saveText(this.drizzle.db, toVersionId, text)
			} catch (error) {
				this.logger.warn(`Copying text to version ${toVersionId} failed: ${String(error)}`)
			}
		})
		return this.extractionQueue
	}

	/** Resolves once every queued text extraction has finished. */
	textIndexingIdle(): Promise<void> {
		return this.extractionQueue
	}

	private async currentVersionNumber(versionId: number | null): Promise<number | null> {
		if (versionId === null) return null
		return (await this.repository.findVersionById(this.drizzle.db, versionId))?.version ?? null
	}

	private async liveFileNamed(db: MySql2Database, folderId: number | null, name: string) {
		return (await this.repository.liveFilesIn(db, folderId)).find(
			(f) => nameKey(f.name) === nameKey(name),
		)
	}

	private async assertFileNameFree(
		tx: MySql2Database,
		folderId: number | null,
		name: string,
		exceptId?: number,
	): Promise<void> {
		const taken = await this.liveFileNamed(tx, folderId, name)
		if (taken && taken.id !== exceptId) {
			throw new ConflictException(`A file named ${taken.name} already exists in that folder`)
		}
	}

	private async assertFolderNameFree(
		tx: MySql2Database,
		parentId: number | null,
		name: string,
		exceptId?: number,
	): Promise<void> {
		const names = await this.repository.liveFolderNames(tx, parentId, exceptId)
		const taken = names.find((n) => nameKey(n) === nameKey(name))
		if (taken) throw new ConflictException(`A folder named ${taken} already exists there`)
	}

	private assertFolderCanMove(tree: FolderTree, folderId: number, parentId: number | null): void {
		if (!tree.canSee(parentId)) throw notFound("Folder")
		if (parentId !== null && tree.subtree(folderId).includes(parentId)) {
			throw new BadRequestException("A folder cannot be moved into itself")
		}
		if (tree.depth(parentId) + tree.height(folderId) > LIBRARY_MAX_DEPTH) {
			throw new BadRequestException(`Folders can be at most ${LIBRARY_MAX_DEPTH} levels deep`)
		}
	}

	private async item(fileId: number): Promise<LibraryFileItem> {
		const [item] = await this.withTags(await this.repository.fileItemsByIds([fileId]))
		if (!item) throw notFound("File")
		return item
	}

	private async withTags(rows: FileItemRow[]): Promise<LibraryFileItem[]> {
		const tags = await this.repository.tagsForFiles(rows.map((r) => r.id))
		return rows.map((r) => ({
			id: r.id,
			name: r.name,
			folderId: r.folderId,
			contentType: r.contentType,
			size: r.size,
			version: r.version,
			versionCount: r.versionCount,
			tags: tags.get(r.id) ?? [],
			updatedAt: r.updatedAt,
			updatedBy: r.updatedBy,
			published: r.published
				? { ...r.published, documentType: r.published.documentType as DocumentTypeCode }
				: null,
		}))
	}
}

const now = () => toDbString(new Date())

const toNode = (f: TreeFolder): LibraryFolderNode => ({
	id: f.id,
	name: f.name,
	parentId: f.parentId,
	restricted: f.restricted,
})

const pathOf = (tree: FolderTree, folderId: number | null) =>
	tree.path(folderId).map((f) => ({ id: f.id, name: f.name }))

/** "Budget.xlsx" version 2 downloads as "Budget (v2).xlsx". */
function versionedName(name: string, version: number): string {
	const ext = libraryExtension(name)
	return ext
		? `${name.slice(0, -(ext.length + 1))} (v${version}).${name.slice(-ext.length)}`
		: `${name} (v${version})`
}

function folderName(value: unknown): string {
	const name = normalizeName(typeof value === "string" ? value : "")
	const error = invalidName(name, FOLDER_NAME_MAX)
	if (error) throw new BadRequestException(error)
	return name
}

function fileName(value: unknown): string {
	const name = normalizeName(typeof value === "string" ? value : "")
	const error = invalidName(name, FILE_NAME_MAX)
	if (error) throw new BadRequestException(error)
	return name
}

/** undefined when absent, null for the root, otherwise a positive integer id. */
function optionalId(value: unknown, field: string): number | null | undefined {
	if (value === undefined || value === null) return value
	if (typeof value === "number" && Number.isInteger(value) && value > 0) return value
	throw new BadRequestException(`${field} must be an id or null`)
}

/** One to LIBRARY_MAX_BULK_FILES distinct file ids. */
function bulkFileIds(value: unknown): number[] {
	const ids = idList(value, "fileIds")
	if (ids.length === 0) throw new BadRequestException("Choose at least one file")
	if (ids.length > LIBRARY_MAX_BULK_FILES) {
		throw new BadRequestException(`Choose at most ${LIBRARY_MAX_BULK_FILES} files at a time`)
	}
	return [...new Set(ids)]
}

/** Tag names, normalized, each within MAX_TAG_LENGTH. */
function tagNameList(value: unknown, field: string): string[] {
	if (!Array.isArray(value) || value.some((n) => typeof n !== "string")) {
		throw new BadRequestException(`${field} must be a list of tag names`)
	}
	const names = normalizeTagNames(value as string[])
	if (names.some((n) => n.length > MAX_TAG_LENGTH)) {
		throw new BadRequestException(`Tags can be at most ${MAX_TAG_LENGTH} characters`)
	}
	return names
}

function idList(value: unknown, field: string): number[] {
	if (!Array.isArray(value) || value.some((v) => !Number.isInteger(v) || (v as number) <= 0)) {
		throw new BadRequestException(`${field} must be a list of ids`)
	}
	return value as number[]
}
