import { and, asc, count, desc, eq, inArray, like, sql, type SQL } from "drizzle-orm"
import type { MySql2Database } from "drizzle-orm/mysql2"

import { Inject, Injectable } from "@nestjs/common"

import { containing, type Paging } from "../common"

import {
	DrizzleService,
	contentTag,
	documentTag,
	event,
	photo,
	photoTag,
	player,
	type ContentTagRow,
	type PhotoRow,
} from "../database"

export type Tx = MySql2Database

export interface PhotoFilter {
	q?: string
	year?: number
	tag?: string
}

export interface Rows<T> {
	rows: T[]
	total: number
}

export interface TagCounts {
	tag: ContentTagRow
	photos: number
	documents: number
	events: number
}

@Injectable()
export class PhotosRepository {
	constructor(@Inject(DrizzleService) private readonly drizzle: DrizzleService) {}

	/** Club photos (not profile pictures), newest first, matching a caption. */
	async list(filter: PhotoFilter, paging: Paging): Promise<Rows<PhotoRow>> {
		const where: SQL[] = [sql`${photo.year} <> 0`]
		if (filter.q) where.push(like(photo.caption, containing(filter.q)))
		if (filter.year !== undefined) where.push(eq(photo.year, filter.year))
		if (filter.tag !== undefined) {
			where.push(
				inArray(
					photo.id,
					this.drizzle.db
						.select({ id: photoTag.photoId })
						.from(photoTag)
						.innerJoin(contentTag, eq(contentTag.id, photoTag.tagId))
						.where(eq(contentTag.name, filter.tag)),
				),
			)
		}
		const rows = await this.drizzle.db
			.select()
			.from(photo)
			.where(and(...where))
			.orderBy(desc(photo.id))
			.limit(paging.pageSize)
			.offset(paging.offset)
		const [counted] = await this.drizzle.db
			.select({ n: count() })
			.from(photo)
			.where(and(...where))
		return { rows, total: counted?.n ?? 0 }
	}

	async find(id: number): Promise<PhotoRow | undefined> {
		const [row] = await this.drizzle.db.select().from(photo).where(eq(photo.id, id))
		return row
	}

	/** The stored original of every photo and profile picture. */
	async rawImages(): Promise<string[]> {
		const rows = await this.drizzle.db
			.selectDistinct({ rawImage: photo.rawImage })
			.from(photo)
			.orderBy(asc(photo.rawImage))
		return rows.map((r) => r.rawImage)
	}

	async lock(tx: Tx, id: number): Promise<PhotoRow | undefined> {
		const [row] = await tx.select().from(photo).where(eq(photo.id, id)).for("update")
		return row
	}

	/** Tags per photo, sorted by name. */
	async tagsFor(
		photoIds: number[],
		db: Tx = this.drizzle.db,
	): Promise<Map<number, { id: number; name: string }[]>> {
		const byPhoto = new Map<number, { id: number; name: string }[]>()
		if (photoIds.length === 0) return byPhoto
		const rows = await db
			.select({ photoId: photoTag.photoId, id: contentTag.id, name: contentTag.name })
			.from(photoTag)
			.innerJoin(contentTag, eq(contentTag.id, photoTag.tagId))
			.where(inArray(photoTag.photoId, photoIds))
			.orderBy(asc(contentTag.name))
		for (const row of rows) {
			byPhoto.set(row.photoId, [
				...(byPhoto.get(row.photoId) ?? []),
				{ id: row.id, name: row.name },
			])
		}
		return byPhoto
	}

	async insert(tx: Tx, values: Omit<PhotoRow, "id">): Promise<number> {
		const [result] = await tx.insert(photo).values(values)
		return Number(result.insertId)
	}

	async update(tx: Tx, id: number, values: Partial<Omit<PhotoRow, "id">>): Promise<void> {
		await tx.update(photo).set(values).where(eq(photo.id, id))
	}

	async delete(tx: Tx, id: number): Promise<void> {
		await tx.delete(photoTag).where(eq(photoTag.photoId, id))
		await tx.delete(photo).where(eq(photo.id, id))
	}

	/** Replaces a photo's tags, creating tags that don't exist yet (by exact name). */
	async setTags(tx: Tx, photoId: number, names: string[]): Promise<void> {
		await tx.delete(photoTag).where(eq(photoTag.photoId, photoId))
		for (const name of names) {
			const tagId = await this.tagIdFor(tx, name)
			await tx.insert(photoTag).values({ photoId, tagId })
		}
	}

	private async tagIdFor(tx: Tx, name: string): Promise<number> {
		const [found] = await tx
			.select({ id: contentTag.id })
			.from(contentTag)
			.where(eq(contentTag.name, name))
			.limit(1)
		if (found) return found.id
		const [result] = await tx.insert(contentTag).values({ name })
		return Number(result.insertId)
	}

	async profilePictureOwners(tx: Tx, photoId: number): Promise<number> {
		const [row] = await tx
			.select({ n: count() })
			.from(player)
			.where(eq(player.profilePictureId, photoId))
		return row?.n ?? 0
	}

	async setProfilePicture(tx: Tx, playerId: number, photoId: number): Promise<void> {
		await tx.update(player).set({ profilePictureId: photoId }).where(eq(player.id, playerId))
	}

	async lockPlayerPicture(tx: Tx, playerId: number): Promise<number | null | undefined> {
		const [row] = await tx
			.select({ profilePictureId: player.profilePictureId })
			.from(player)
			.where(eq(player.id, playerId))
			.for("update")
		return row ? row.profilePictureId : undefined
	}

	// ── Tags ──

	/** Tags by name with their uses, matching a name. */
	async tagCounts(filter: { q?: string; id?: number }, paging?: Paging): Promise<Rows<TagCounts>> {
		const photos = this.drizzle.db
			.select({ tagId: photoTag.tagId, n: count().as("photo_n") })
			.from(photoTag)
			.groupBy(photoTag.tagId)
			.as("photo_counts")
		const documents = this.drizzle.db
			.select({ tagId: documentTag.tagId, n: count().as("document_n") })
			.from(documentTag)
			.groupBy(documentTag.tagId)
			.as("document_counts")
		const events = this.drizzle.db
			.select({ tagId: event.defaultTagId, n: count().as("event_n") })
			.from(event)
			.groupBy(event.defaultTagId)
			.as("event_counts")
		const where: SQL[] = []
		if (filter.q) where.push(like(contentTag.name, containing(filter.q)))
		if (filter.id !== undefined) where.push(eq(contentTag.id, filter.id))
		const rows = await this.drizzle.db
			.select({
				tag: contentTag,
				photos: sql<number>`coalesce(${photos.n}, 0)`,
				documents: sql<number>`coalesce(${documents.n}, 0)`,
				events: sql<number>`coalesce(${events.n}, 0)`,
			})
			.from(contentTag)
			.leftJoin(photos, eq(photos.tagId, contentTag.id))
			.leftJoin(documents, eq(documents.tagId, contentTag.id))
			.leftJoin(events, eq(events.tagId, contentTag.id))
			.where(and(...where))
			.orderBy(asc(contentTag.name))
			.limit(paging?.pageSize ?? 1)
			.offset(paging?.offset ?? 0)
		const [counted] = await this.drizzle.db
			.select({ n: count() })
			.from(contentTag)
			.where(and(...where))
		return {
			rows: rows.map((r) => ({
				tag: r.tag,
				photos: Number(r.photos),
				documents: Number(r.documents),
				events: Number(r.events),
			})),
			total: counted?.n ?? 0,
		}
	}

	/** Every tag, by name, for select inputs and pickers. */
	async tagChoices(): Promise<{ id: number; name: string }[]> {
		return this.drizzle.db
			.select({ id: contentTag.id, name: contentTag.name })
			.from(contentTag)
			.orderBy(asc(contentTag.name))
	}

	async lockTag(tx: Tx, id: number): Promise<ContentTagRow | undefined> {
		const [row] = await tx.select().from(contentTag).where(eq(contentTag.id, id)).for("update")
		return row
	}

	async tagByName(tx: Tx, name: string): Promise<ContentTagRow | undefined> {
		const [row] = await tx.select().from(contentTag).where(eq(contentTag.name, name)).limit(1)
		return row
	}

	async tagUses(tx: Tx, id: number): Promise<number> {
		const [p] = await tx.select({ n: count() }).from(photoTag).where(eq(photoTag.tagId, id))
		const [d] = await tx.select({ n: count() }).from(documentTag).where(eq(documentTag.tagId, id))
		const [e] = await tx.select({ n: count() }).from(event).where(eq(event.defaultTagId, id))
		return (p?.n ?? 0) + (d?.n ?? 0) + (e?.n ?? 0)
	}

	async insertTag(tx: Tx, name: string): Promise<number> {
		const [result] = await tx.insert(contentTag).values({ name })
		return Number(result.insertId)
	}

	async renameTag(tx: Tx, id: number, name: string): Promise<void> {
		await tx.update(contentTag).set({ name }).where(eq(contentTag.id, id))
	}

	async deleteTag(tx: Tx, id: number): Promise<void> {
		await tx.delete(contentTag).where(eq(contentTag.id, id))
	}
}
