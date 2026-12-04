import { and, asc, desc, eq, inArray, isNotNull, isNull, sql, type SQL } from "drizzle-orm"
import type { MySql2Database } from "drizzle-orm/mysql2"
import { alias } from "drizzle-orm/mysql-core"

import { Inject, Injectable } from "@nestjs/common"
import { ADMIN_ROLE_GROUPS, type AdminRole } from "@repo/domain/types"

import {
	authGroup,
	authUser,
	authUserGroups,
	DrizzleService,
	libraryFile,
	libraryFileTag,
	libraryFileText,
	libraryFileVersion,
	libraryFolder,
	libraryFolderRole,
	libraryPublication,
	libraryTag,
} from "../database"
import type { TreeFolder } from "./folder-tree"

export type FolderRow = typeof libraryFolder.$inferSelect
export type FileRow = typeof libraryFile.$inferSelect
export type VersionRow = typeof libraryFileVersion.$inferSelect

/** A live file with its current version, as listed. */
export interface FileItemRow {
	id: number
	name: string
	folderId: number | null
	createdAt: string
	updatedAt: string
	contentType: string
	size: number
	version: number
	versionCount: number
	createdBy: string
	updatedBy: string
	/** Set when the file is published (ADR 0007, amended). */
	published: { title: string; documentType: string; eventId: number | null } | null
}

export interface VersionItemRow {
	version: number
	originalFilename: string
	contentType: string
	size: number
	uploadedAt: string
	uploadedBy: string
	restoredFromVersion: number | null
}

export interface SearchHit {
	fileId: number
	folderId: number | null
	snippet: string | null
}

export interface TrashRow {
	type: "folder" | "file"
	id: number
	name: string
	parentId: number | null
	deletedAt: string
	deletedBy: string
	deletedBatchId: string
}

export interface MemberRow {
	userId: number
	firstName: string
	lastName: string
	email: string
	isSuperuser: boolean
	groups: string[]
}

const roleOfGroup = (name: string): AdminRole | undefined =>
	(Object.keys(ADMIN_ROLE_GROUPS) as AdminRole[]).find((role) => ADMIN_ROLE_GROUPS[role] === name)

const fullName = (first: string | null, last: string | null) =>
	`${first ?? ""} ${last ?? ""}`.trim()

const updatedByUser = alias(authUser, "updated_by_user")
const createdByUser = alias(authUser, "created_by_user")

/** Drizzle access for the Document Library. Rules live in LibraryService. */
@Injectable()
export class LibraryRepository {
	constructor(@Inject(DrizzleService) private readonly drizzle: DrizzleService) {}

	get db(): MySql2Database {
		return this.drizzle.db
	}

	// ── Folders ──────────────────────────────────────────────────────────

	/** Every live folder, with the roles of each restriction. */
	async liveTree(db: MySql2Database = this.db): Promise<TreeFolder[]> {
		const [folders, grants] = await Promise.all([
			db
				.select({
					id: libraryFolder.id,
					name: libraryFolder.name,
					parentId: libraryFolder.parentId,
					restricted: libraryFolder.restricted,
				})
				.from(libraryFolder)
				.where(isNull(libraryFolder.deletedAt))
				.orderBy(asc(libraryFolder.name)),
			db
				.select({ folderId: libraryFolderRole.folderId, groupName: authGroup.name })
				.from(libraryFolderRole)
				.innerJoin(authGroup, eq(authGroup.id, libraryFolderRole.groupId)),
		])
		const rolesOf = new Map<number, AdminRole[]>()
		for (const g of grants) {
			const role = roleOfGroup(g.groupName)
			if (role) rolesOf.set(g.folderId, [...(rolesOf.get(g.folderId) ?? []), role])
		}
		return folders.map((f) => ({
			...f,
			restricted: f.restricted === 1,
			roles: f.restricted === 1 ? (rolesOf.get(f.id) ?? []).sort() : [],
		}))
	}

	/** Every folder, live or in Trash (for Trash locations). */
	async allFolders(): Promise<FolderRow[]> {
		return this.db.select().from(libraryFolder)
	}

	async lockFolder(tx: MySql2Database, id: number): Promise<FolderRow | undefined> {
		const [row] = await tx
			.select()
			.from(libraryFolder)
			.where(eq(libraryFolder.id, id))
			.for("update")
		return row
	}

	async insertFolder(
		tx: MySql2Database,
		values: typeof libraryFolder.$inferInsert,
	): Promise<number> {
		const [result] = await tx.insert(libraryFolder).values(values)
		return result.insertId
	}

	async updateFolders(
		tx: MySql2Database,
		ids: number[],
		set: Partial<typeof libraryFolder.$inferInsert>,
	): Promise<void> {
		if (ids.length === 0) return
		await tx.update(libraryFolder).set(set).where(inArray(libraryFolder.id, ids))
	}

	async setFolderRoles(tx: MySql2Database, folderId: number, roles: AdminRole[]): Promise<void> {
		await tx.delete(libraryFolderRole).where(eq(libraryFolderRole.folderId, folderId))
		if (roles.length === 0) return
		const groups = await tx
			.select({ id: authGroup.id, name: authGroup.name })
			.from(authGroup)
			.where(
				inArray(
					authGroup.name,
					roles.map((role) => ADMIN_ROLE_GROUPS[role]),
				),
			)
		if (groups.length !== roles.length)
			throw new Error(`Missing role groups for ${roles.join(", ")}`)
		await tx.insert(libraryFolderRole).values(groups.map((g) => ({ folderId, groupId: g.id })))
	}

	async folderRoles(tx: MySql2Database, folderId: number): Promise<AdminRole[]> {
		const rows = await tx
			.select({ groupName: authGroup.name })
			.from(libraryFolderRole)
			.innerJoin(authGroup, eq(authGroup.id, libraryFolderRole.groupId))
			.where(eq(libraryFolderRole.folderId, folderId))
		return rows
			.map((r) => roleOfGroup(r.groupName))
			.filter((role): role is AdminRole => role !== undefined)
			.sort()
	}

	/** Names of the live folders directly inside a parent (null for the root). */
	async liveFolderNames(
		tx: MySql2Database,
		parentId: number | null,
		exceptId?: number,
	): Promise<string[]> {
		const rows = await tx
			.select({ id: libraryFolder.id, name: libraryFolder.name })
			.from(libraryFolder)
			.where(
				and(
					isNull(libraryFolder.deletedAt),
					parentId === null ? isNull(libraryFolder.parentId) : eq(libraryFolder.parentId, parentId),
				),
			)
		return rows.filter((r) => r.id !== exceptId).map((r) => r.name)
	}

	/** Marks folders and files deleted as one batch. */
	async trash(
		tx: MySql2Database,
		folderIds: number[],
		fileIds: number[],
		stamp: { deletedAt: string; deletedById: number; deletedBatchId: string },
	): Promise<void> {
		await this.updateFolders(tx, folderIds, stamp)
		if (fileIds.length > 0) {
			await tx.update(libraryFile).set(stamp).where(inArray(libraryFile.id, fileIds))
		}
	}

	/** Brings back everything deleted in a batch. */
	async untrashBatch(tx: MySql2Database, batchId: string): Promise<void> {
		const clear = { deletedAt: null, deletedById: null, deletedBatchId: null }
		await tx.update(libraryFolder).set(clear).where(eq(libraryFolder.deletedBatchId, batchId))
		await tx.update(libraryFile).set(clear).where(eq(libraryFile.deletedBatchId, batchId))
	}

	async foldersInBatch(tx: MySql2Database, batchId: string): Promise<FolderRow[]> {
		return tx.select().from(libraryFolder).where(eq(libraryFolder.deletedBatchId, batchId))
	}

	// ── Files ────────────────────────────────────────────────────────────

	/** Live files matching `where`, with their current version, by name. */
	async fileItems(where: SQL | undefined, db: MySql2Database = this.db): Promise<FileItemRow[]> {
		const rows = await db
			.select({
				id: libraryFile.id,
				name: libraryFile.name,
				folderId: libraryFile.folderId,
				createdAt: libraryFile.createdAt,
				updatedAt: libraryFile.updatedAt,
				contentType: libraryFileVersion.contentType,
				size: libraryFileVersion.size,
				version: libraryFileVersion.version,
				versionCount: sql<number>`(select count(*) from ${libraryFileVersion} as vc where vc.file_id = ${libraryFile.id})`,
				createdByFirst: createdByUser.firstName,
				createdByLast: createdByUser.lastName,
				updatedByFirst: updatedByUser.firstName,
				updatedByLast: updatedByUser.lastName,
				publishedTitle: libraryPublication.title,
				publishedType: libraryPublication.documentType,
				publishedEventId: libraryPublication.eventId,
			})
			.from(libraryFile)
			.innerJoin(libraryFileVersion, eq(libraryFileVersion.id, libraryFile.currentVersionId))
			.leftJoin(libraryPublication, eq(libraryPublication.fileId, libraryFile.id))
			.innerJoin(createdByUser, eq(createdByUser.id, libraryFile.createdById))
			.innerJoin(updatedByUser, eq(updatedByUser.id, libraryFile.updatedById))
			.where(and(isNull(libraryFile.deletedAt), where))
			.orderBy(asc(libraryFile.name))
		return rows.map(
			({
				createdByFirst,
				createdByLast,
				updatedByFirst,
				updatedByLast,
				publishedTitle,
				publishedType,
				publishedEventId,
				...row
			}) => ({
				...row,
				versionCount: Number(row.versionCount),
				createdBy: fullName(createdByFirst, createdByLast),
				updatedBy: fullName(updatedByFirst, updatedByLast),
				published:
					publishedTitle !== null && publishedType !== null
						? { title: publishedTitle, documentType: publishedType, eventId: publishedEventId }
						: null,
			}),
		)
	}

	async filesInFolder(folderId: number | null): Promise<FileItemRow[]> {
		return this.fileItems(
			folderId === null ? isNull(libraryFile.folderId) : eq(libraryFile.folderId, folderId),
		)
	}

	async fileItemsByIds(ids: number[]): Promise<FileItemRow[]> {
		if (ids.length === 0) return []
		return this.fileItems(inArray(libraryFile.id, ids))
	}

	async findFile(db: MySql2Database, id: number): Promise<FileRow | undefined> {
		const [row] = await db.select().from(libraryFile).where(eq(libraryFile.id, id))
		return row
	}

	async lockFile(tx: MySql2Database, id: number): Promise<FileRow | undefined> {
		const [row] = await tx.select().from(libraryFile).where(eq(libraryFile.id, id)).for("update")
		return row
	}

	/** Live files directly in a folder (null for the root), for name checks. */
	async liveFilesIn(tx: MySql2Database, folderId: number | null): Promise<FileRow[]> {
		return tx
			.select()
			.from(libraryFile)
			.where(
				and(
					isNull(libraryFile.deletedAt),
					folderId === null ? isNull(libraryFile.folderId) : eq(libraryFile.folderId, folderId),
				),
			)
	}

	async liveFileIdsInFolders(tx: MySql2Database, folderIds: number[]): Promise<number[]> {
		if (folderIds.length === 0) return []
		const rows = await tx
			.select({ id: libraryFile.id })
			.from(libraryFile)
			.where(and(isNull(libraryFile.deletedAt), inArray(libraryFile.folderId, folderIds)))
		return rows.map((r) => r.id)
	}

	async insertFile(tx: MySql2Database, values: typeof libraryFile.$inferInsert): Promise<number> {
		const [result] = await tx.insert(libraryFile).values(values)
		return result.insertId
	}

	async updateFile(
		tx: MySql2Database,
		id: number,
		set: Partial<typeof libraryFile.$inferInsert>,
	): Promise<void> {
		await tx.update(libraryFile).set(set).where(eq(libraryFile.id, id))
	}

	// ── Versions and text ────────────────────────────────────────────────

	async insertVersion(
		tx: MySql2Database,
		values: typeof libraryFileVersion.$inferInsert,
	): Promise<number> {
		const [result] = await tx.insert(libraryFileVersion).values(values)
		return result.insertId
	}

	async latestVersionNumber(tx: MySql2Database, fileId: number): Promise<number> {
		const [row] = await tx
			.select({ version: sql<number>`coalesce(max(${libraryFileVersion.version}), 0)` })
			.from(libraryFileVersion)
			.where(eq(libraryFileVersion.fileId, fileId))
		return Number(row?.version ?? 0)
	}

	async findVersion(
		db: MySql2Database,
		fileId: number,
		version: number,
	): Promise<VersionRow | undefined> {
		const [row] = await db
			.select()
			.from(libraryFileVersion)
			.where(and(eq(libraryFileVersion.fileId, fileId), eq(libraryFileVersion.version, version)))
		return row
	}

	async findVersionById(db: MySql2Database, id: number): Promise<VersionRow | undefined> {
		const [row] = await db.select().from(libraryFileVersion).where(eq(libraryFileVersion.id, id))
		return row
	}

	/** A file's versions, newest first. */
	async versionItems(fileId: number): Promise<VersionItemRow[]> {
		const restoredFrom = alias(libraryFileVersion, "restored_from")
		const rows = await this.db
			.select({
				version: libraryFileVersion.version,
				originalFilename: libraryFileVersion.originalFilename,
				contentType: libraryFileVersion.contentType,
				size: libraryFileVersion.size,
				uploadedAt: libraryFileVersion.uploadedAt,
				firstName: authUser.firstName,
				lastName: authUser.lastName,
				restoredFromVersion: restoredFrom.version,
			})
			.from(libraryFileVersion)
			.innerJoin(authUser, eq(authUser.id, libraryFileVersion.uploadedById))
			.leftJoin(restoredFrom, eq(restoredFrom.id, libraryFileVersion.restoredFromVersionId))
			.where(eq(libraryFileVersion.fileId, fileId))
			.orderBy(desc(libraryFileVersion.version))
		return rows.map(({ firstName, lastName, ...row }) => ({
			...row,
			uploadedBy: fullName(firstName, lastName),
		}))
	}

	/**
	 * True if a live file in the folder was uploaded from a file with this name and contents
	 * (its current version), so a re-run import can skip it.
	 */
	async hasImported(
		folderId: number | null,
		originalFilename: string,
		sha256: string,
	): Promise<boolean> {
		const [row] = await this.db
			.select({ id: libraryFile.id })
			.from(libraryFile)
			.innerJoin(libraryFileVersion, eq(libraryFileVersion.id, libraryFile.currentVersionId))
			.where(
				and(
					isNull(libraryFile.deletedAt),
					folderId === null ? isNull(libraryFile.folderId) : eq(libraryFile.folderId, folderId),
					eq(libraryFileVersion.originalFilename, originalFilename),
					eq(libraryFileVersion.sha256, sha256),
				),
			)
		return !!row
	}

	/** An active user by email, with their group names, to act as the import's actor. */
	async findUserByEmail(email: string): Promise<(MemberRow & { isStaff: boolean }) | undefined> {
		const [user] = await this.db
			.select({
				userId: authUser.id,
				firstName: authUser.firstName,
				lastName: authUser.lastName,
				email: authUser.email,
				isSuperuser: authUser.isSuperuser,
				isStaff: authUser.isStaff,
			})
			.from(authUser)
			.where(and(eq(authUser.email, email), eq(authUser.isActive, 1)))
		if (!user) return undefined
		const groups = await this.db
			.select({ name: authGroup.name })
			.from(authUserGroups)
			.innerJoin(authGroup, eq(authGroup.id, authUserGroups.groupId))
			.where(eq(authUserGroups.userId, user.userId))
		return {
			...user,
			isSuperuser: user.isSuperuser === 1,
			isStaff: user.isStaff === 1,
			groups: groups.map((g) => g.name),
		}
	}

	async saveText(db: MySql2Database, versionId: number, body: string): Promise<void> {
		await db
			.insert(libraryFileText)
			.values({ versionId, body })
			.onDuplicateKeyUpdate({ set: { body } })
	}

	async findText(db: MySql2Database, versionId: number): Promise<string | undefined> {
		const [row] = await db
			.select({ body: libraryFileText.body })
			.from(libraryFileText)
			.where(eq(libraryFileText.versionId, versionId))
		return row?.body
	}

	// ── Search ───────────────────────────────────────────────────────────

	/**
	 * Live files whose name or current-version text matches `query` (MySQL natural-language
	 * full-text search, plus a substring match on the name for short or partial words),
	 * and/or that carry `tag`, in the visible folders (or the root). Best matches first.
	 */
	async search(
		query: string | null,
		tag: string | null,
		visibleFolderIds: number[],
		limit: number,
	): Promise<SearchHit[]> {
		const visible =
			visibleFolderIds.length > 0
				? sql`(f.folder_id is null or f.folder_id in (${sql.join(
						visibleFolderIds.map((id) => sql`${id}`),
						sql`, `,
					)}))`
				: sql`f.folder_id is null`
		const conditions: SQL[] = [sql`f.deleted_at is null`, visible]
		let order = sql`f.name asc`
		let snippet = sql`null`
		if (query) {
			const like = `%${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
			const firstTerm = query.split(/\s+/).find((t) => t.length >= 3) ?? query
			const nameMatch = sql`match(f.name) against (${query} in natural language mode)`
			const textMatch = sql`match(t.body) against (${query} in natural language mode)`
			conditions.push(sql`(${nameMatch} > 0 or f.name like ${like} or ${textMatch} > 0)`)
			order = sql`(${nameMatch} * 2 + coalesce(${textMatch}, 0) + (f.name like ${like})) desc, f.name asc`
			snippet = sql`case when ${textMatch} > 0
				then substring(t.body, greatest(1, locate(${firstTerm}, t.body) - 80), 240) end`
		}
		if (tag) {
			conditions.push(sql`exists (select 1 from core_libraryfiletag ft
				join core_librarytag tg on tg.id = ft.tag_id
				where ft.file_id = f.id and tg.name = ${tag})`)
		}
		const [rows] = (await this.db.execute(sql`
			select f.id as fileId, f.folder_id as folderId, ${snippet} as snippet
			from core_libraryfile f
			left join core_libraryfiletext t on t.version_id = f.current_version_id
			where ${sql.join(conditions, sql` and `)}
			order by ${order}
			limit ${limit}
		`)) as unknown as [SearchHit[]]
		return rows.map((r) => ({
			fileId: Number(r.fileId),
			folderId: r.folderId === null ? null : Number(r.folderId),
			snippet: r.snippet,
		}))
	}

	// ── Tags ─────────────────────────────────────────────────────────────

	/** Tags on each file, by name. */
	async tagsForFiles(fileIds: number[]): Promise<Map<number, { id: number; name: string }[]>> {
		const result = new Map<number, { id: number; name: string }[]>()
		if (fileIds.length === 0) return result
		const rows = await this.db
			.select({ fileId: libraryFileTag.fileId, id: libraryTag.id, name: libraryTag.name })
			.from(libraryFileTag)
			.innerJoin(libraryTag, eq(libraryTag.id, libraryFileTag.tagId))
			.where(inArray(libraryFileTag.fileId, fileIds))
			.orderBy(asc(libraryTag.name))
		for (const { fileId, ...tag } of rows) result.set(fileId, [...(result.get(fileId) ?? []), tag])
		return result
	}

	/**
	 * A file's tag names as last committed: a locking read, so a write that waited on the
	 * file's lock sees another transaction's tags rather than its own earlier snapshot.
	 */
	async lockFileTagNames(tx: MySql2Database, fileId: number): Promise<string[]> {
		const rows = await tx
			.select({ name: libraryTag.name })
			.from(libraryFileTag)
			.innerJoin(libraryTag, eq(libraryTag.id, libraryFileTag.tagId))
			.where(eq(libraryFileTag.fileId, fileId))
			.orderBy(asc(libraryTag.name))
			.for("update")
		return rows.map((r) => r.name)
	}

	/** Finds each tag by name (ignoring case), creating the missing ones. */
	async findOrCreateTags(
		tx: MySql2Database,
		names: string[],
		createdById: number,
		createdAt: string,
	): Promise<{ id: number; name: string }[]> {
		if (names.length === 0) return []
		await tx
			.insert(libraryTag)
			.values(names.map((name) => ({ name, createdById, createdAt })))
			// An existing tag (the collation ignores case) keeps its spelling.
			.onDuplicateKeyUpdate({ set: { name: sql`${libraryTag.name}` } })
		// A locking read: a plain one would miss a tag another transaction created and
		// committed after this one's snapshot began.
		return tx
			.select({ id: libraryTag.id, name: libraryTag.name })
			.from(libraryTag)
			.where(inArray(libraryTag.name, names))
			.for("update")
	}

	/** Each name as an existing tag spells it (the collation ignores case), or as given when new. */
	async spellTagNames(db: MySql2Database, names: string[]): Promise<string[]> {
		if (names.length === 0) return []
		const existing = await db
			.select({ name: libraryTag.name })
			.from(libraryTag)
			.where(inArray(libraryTag.name, names))
		const spelling = new Map(existing.map((t) => [t.name.toLowerCase(), t.name]))
		return names.map((n) => spelling.get(n.toLowerCase()) ?? n)
	}

	async replaceFileTags(tx: MySql2Database, fileId: number, tagIds: number[]): Promise<void> {
		await tx.delete(libraryFileTag).where(eq(libraryFileTag.fileId, fileId))
		if (tagIds.length > 0) {
			await tx.insert(libraryFileTag).values(tagIds.map((tagId) => ({ fileId, tagId })))
		}
	}

	/** Every tag with the files using it (live files only). */
	async tagsWithFiles(): Promise<
		{ id: number; name: string; files: { folderId: number | null }[] }[]
	> {
		const [tags, links] = await Promise.all([
			this.db
				.select({ id: libraryTag.id, name: libraryTag.name })
				.from(libraryTag)
				.orderBy(asc(libraryTag.name)),
			this.db
				.select({ tagId: libraryFileTag.tagId, folderId: libraryFile.folderId })
				.from(libraryFileTag)
				.innerJoin(libraryFile, eq(libraryFile.id, libraryFileTag.fileId))
				.where(isNull(libraryFile.deletedAt)),
		])
		return tags.map((tag) => ({
			...tag,
			files: links.filter((l) => l.tagId === tag.id).map((l) => ({ folderId: l.folderId })),
		}))
	}

	async lockTag(tx: MySql2Database, id: number): Promise<{ id: number; name: string } | undefined> {
		const [row] = await tx
			.select({ id: libraryTag.id, name: libraryTag.name })
			.from(libraryTag)
			.where(eq(libraryTag.id, id))
			.for("update")
		return row
	}

	async findTagByName(
		tx: MySql2Database,
		name: string,
	): Promise<{ id: number; name: string } | undefined> {
		const [row] = await tx
			.select({ id: libraryTag.id, name: libraryTag.name })
			.from(libraryTag)
			.where(eq(libraryTag.name, name))
		return row
	}

	async renameTag(tx: MySql2Database, id: number, name: string): Promise<void> {
		await tx.update(libraryTag).set({ name }).where(eq(libraryTag.id, id))
	}

	async tagFileIds(tx: MySql2Database, tagId: number): Promise<number[]> {
		const rows = await tx
			.select({ fileId: libraryFileTag.fileId })
			.from(libraryFileTag)
			.where(eq(libraryFileTag.tagId, tagId))
		return rows.map((r) => r.fileId).sort((a, b) => a - b)
	}

	/** Moves a tag's links to another tag, dropping links the file already has, and deletes it. */
	async mergeTag(tx: MySql2Database, fromId: number, intoId: number): Promise<void> {
		await tx.execute(sql`
			insert ignore into core_libraryfiletag (file_id, tag_id)
			select file_id, ${intoId} from core_libraryfiletag where tag_id = ${fromId}
		`)
		await this.deleteTag(tx, fromId)
	}

	async deleteTag(tx: MySql2Database, id: number): Promise<void> {
		await tx.delete(libraryFileTag).where(eq(libraryFileTag.tagId, id))
		await tx.delete(libraryTag).where(eq(libraryTag.id, id))
	}

	// ── Trash ────────────────────────────────────────────────────────────

	/** Deleted folders and files, newest first. */
	async trashRows(): Promise<TrashRow[]> {
		const [folders, files] = await Promise.all([
			this.db
				.select({
					id: libraryFolder.id,
					name: libraryFolder.name,
					parentId: libraryFolder.parentId,
					deletedAt: libraryFolder.deletedAt,
					deletedBatchId: libraryFolder.deletedBatchId,
					firstName: authUser.firstName,
					lastName: authUser.lastName,
				})
				.from(libraryFolder)
				.innerJoin(authUser, eq(authUser.id, libraryFolder.deletedById))
				.where(isNotNull(libraryFolder.deletedAt)),
			this.db
				.select({
					id: libraryFile.id,
					name: libraryFile.name,
					parentId: libraryFile.folderId,
					deletedAt: libraryFile.deletedAt,
					deletedBatchId: libraryFile.deletedBatchId,
					firstName: authUser.firstName,
					lastName: authUser.lastName,
				})
				.from(libraryFile)
				.innerJoin(authUser, eq(authUser.id, libraryFile.deletedById))
				.where(isNotNull(libraryFile.deletedAt)),
		])
		const toRow =
			(type: "folder" | "file") =>
			({ firstName, lastName, ...row }: (typeof folders)[number]): TrashRow => ({
				type,
				...row,
				deletedAt: row.deletedAt!,
				deletedBatchId: row.deletedBatchId!,
				deletedBy: fullName(firstName, lastName),
			})
		return [...folders.map(toRow("folder")), ...files.map(toRow("file"))].sort((a, b) =>
			b.deletedAt.localeCompare(a.deletedAt),
		)
	}
}
