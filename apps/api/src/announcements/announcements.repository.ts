import { Inject, Injectable } from "@nestjs/common"
import type { AnnouncementStatus } from "@repo/domain/types"
import {
	and,
	asc,
	count,
	desc,
	eq,
	gt,
	inArray,
	like,
	lt,
	lte,
	gte,
	or,
	type SQL,
} from "drizzle-orm"
import type { MySql2Database } from "drizzle-orm/mysql2"

import { containing, type Paging } from "../common"
import {
	DrizzleService,
	announcement,
	announcementDocuments,
	document,
	event,
	toDbString,
	type AnnouncementRow,
} from "../database"

type Tx = MySql2Database

export interface AnnouncementFilter {
	q?: string
	status?: AnnouncementStatus
}

/** The fields an announcement is written with. */
export type AnnouncementValues = Omit<AnnouncementRow, "id">

export interface AnnouncementEvent {
	id: number
	name: string
	startDate: string
}

export interface AnnouncementDocumentRow {
	announcementId: number
	id: number
	title: string
	documentType: string
	year: number | null
}

const eventColumns = { id: event.id, name: event.name, startDate: event.startDate }

@Injectable()
export class AnnouncementsRepository {
	constructor(@Inject(DrizzleService) private readonly drizzle: DrizzleService) {}

	/** Announcements, latest start first, matching a title or text, optionally by status. */
	async list(filter: AnnouncementFilter, paging: Paging) {
		const where: SQL[] = []
		if (filter.q) {
			where.push(
				or(
					like(announcement.title, containing(filter.q)),
					like(announcement.text, containing(filter.q)),
				)!,
			)
		}
		const now = toDbString(new Date())
		if (filter.status === "current") {
			where.push(lte(announcement.starts, now), gte(announcement.expires, now))
		} else if (filter.status === "upcoming") {
			where.push(gt(announcement.starts, now))
		} else if (filter.status === "expired") {
			where.push(lt(announcement.expires, now))
		}
		const rows = await this.drizzle.db
			.select({ announcement, event: eventColumns })
			.from(announcement)
			.leftJoin(event, eq(event.id, announcement.eventId))
			.where(and(...where))
			.orderBy(desc(announcement.starts), desc(announcement.id))
			.limit(paging.pageSize)
			.offset(paging.offset)
		const [counted] = await this.drizzle.db
			.select({ n: count() })
			.from(announcement)
			.where(and(...where))
		return { rows, total: counted?.n ?? 0 }
	}

	async find(id: number) {
		const [row] = await this.drizzle.db
			.select({ announcement, event: eventColumns })
			.from(announcement)
			.leftJoin(event, eq(event.id, announcement.eventId))
			.where(eq(announcement.id, id))
		return row
	}

	/** The documents attached to these announcements, by title. */
	async documentsFor(announcementIds: number[]): Promise<AnnouncementDocumentRow[]> {
		if (announcementIds.length === 0) return []
		return this.drizzle.db
			.select({
				announcementId: announcementDocuments.announcementId,
				id: document.id,
				title: document.title,
				documentType: document.documentType,
				year: document.year,
			})
			.from(announcementDocuments)
			.innerJoin(document, eq(document.id, announcementDocuments.documentId))
			.where(inArray(announcementDocuments.announcementId, announcementIds))
			.orderBy(asc(document.title))
	}

	async lock(tx: Tx, id: number): Promise<AnnouncementRow | undefined> {
		const [row] = await tx.select().from(announcement).where(eq(announcement.id, id)).for("update")
		return row
	}

	async documentIds(tx: Tx, announcementId: number): Promise<number[]> {
		const rows = await tx
			.select({ id: announcementDocuments.documentId })
			.from(announcementDocuments)
			.where(eq(announcementDocuments.announcementId, announcementId))
		return rows.map((r) => r.id).sort((a, b) => a - b)
	}

	async insert(tx: Tx, values: AnnouncementValues): Promise<number> {
		const [result] = await tx.insert(announcement).values(values)
		return result.insertId
	}

	async update(tx: Tx, id: number, values: AnnouncementValues): Promise<void> {
		await tx.update(announcement).set(values).where(eq(announcement.id, id))
	}

	async delete(tx: Tx, id: number): Promise<void> {
		await tx.delete(announcementDocuments).where(eq(announcementDocuments.announcementId, id))
		await tx.delete(announcement).where(eq(announcement.id, id))
	}

	async setDocuments(tx: Tx, announcementId: number, documentIds: number[]): Promise<void> {
		await tx
			.delete(announcementDocuments)
			.where(eq(announcementDocuments.announcementId, announcementId))
		if (documentIds.length > 0) {
			await tx
				.insert(announcementDocuments)
				.values(documentIds.map((documentId) => ({ announcementId, documentId })))
		}
	}

	/** The given ids that aren't documents. */
	async missingDocuments(tx: Tx, ids: number[]): Promise<number[]> {
		if (ids.length === 0) return []
		const found = await tx
			.select({ id: document.id })
			.from(document)
			.where(inArray(document.id, ids))
		const have = new Set(found.map((r) => r.id))
		return ids.filter((id) => !have.has(id))
	}

	async eventExists(tx: Tx, id: number): Promise<boolean> {
		const [row] = await tx.select({ id: event.id }).from(event).where(eq(event.id, id))
		return row !== undefined
	}
}
