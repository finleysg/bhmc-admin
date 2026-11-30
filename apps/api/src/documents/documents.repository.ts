import { and, asc, count, desc, eq, like, or, type SQL } from "drizzle-orm"
import type { MySql2Database } from "drizzle-orm/mysql2"

import { Inject, Injectable } from "@nestjs/common"

import { containing, type Paging } from "../common"

import {
	DrizzleService,
	announcementDocuments,
	clubDocumentCode,
	document,
	documentTag,
	event,
	staticDocument,
	type ClubDocumentCodeRow,
	type DocumentInsert,
	type DocumentRow,
	type StaticDocumentRow,
} from "../database"

export type Tx = MySql2Database

export interface Rows<T> {
	rows: T[]
	total: number
}

function toSlotRow(row: {
	code: ClubDocumentCodeRow
	staticDocumentId: number | null
	document: DocumentRow | null
	eventType: string | null
}) {
	return {
		code: row.code,
		staticDocumentId: row.staticDocumentId,
		document: row.document ? { document: row.document, eventType: row.eventType } : null,
	}
}

/** A document with its event's type (null when it belongs to no event). */
export interface DocumentWithEvent {
	document: DocumentRow
	eventType: string | null
}

export interface DocumentFilter {
	q?: string
	year?: number
	eventId?: number
	documentType?: string
}

@Injectable()
export class DocumentsRepository {
	constructor(@Inject(DrizzleService) private readonly drizzle: DrizzleService) {}

	private selectWithEvent(db: Tx) {
		return db
			.select({ document, eventType: event.eventType })
			.from(document)
			.leftJoin(event, eq(event.id, document.eventId))
	}

	/** Documents, most recently changed first, matching a title. */
	async list(filter: DocumentFilter, paging: Paging): Promise<Rows<DocumentWithEvent>> {
		const where: SQL[] = []
		if (filter.q) where.push(like(document.title, containing(filter.q)))
		if (filter.year !== undefined) where.push(eq(document.year, filter.year))
		if (filter.eventId !== undefined) where.push(eq(document.eventId, filter.eventId))
		if (filter.documentType !== undefined)
			where.push(eq(document.documentType, filter.documentType))
		const rows = await this.selectWithEvent(this.drizzle.db)
			.where(and(...where))
			.orderBy(desc(document.lastUpdate), desc(document.id))
			.limit(paging.pageSize)
			.offset(paging.offset)
		const [counted] = await this.drizzle.db
			.select({ n: count() })
			.from(document)
			.where(and(...where))
		return { rows, total: counted?.n ?? 0 }
	}

	async find(id: number, db: Tx = this.drizzle.db): Promise<DocumentWithEvent | undefined> {
		const [row] = await this.selectWithEvent(db).where(eq(document.id, id))
		return row
	}

	async lock(tx: Tx, id: number): Promise<DocumentRow | undefined> {
		const [row] = await tx.select().from(document).where(eq(document.id, id)).for("update")
		return row
	}

	async eventExists(tx: Tx, id: number): Promise<boolean> {
		const [row] = await tx.select({ id: event.id }).from(event).where(eq(event.id, id))
		return row !== undefined
	}

	async insert(tx: Tx, values: Omit<DocumentInsert, "id">): Promise<number> {
		const [result] = await tx.insert(document).values(values)
		return Number(result.insertId)
	}

	async update(tx: Tx, id: number, values: Partial<DocumentInsert>): Promise<void> {
		await tx.update(document).set(values).where(eq(document.id, id))
	}

	/** Deletes a document with its tag links (Django's CASCADE lives in its ORM, not the schema). */
	async delete(tx: Tx, id: number): Promise<void> {
		await tx.delete(documentTag).where(eq(documentTag.documentId, id))
		await tx.delete(document).where(eq(document.id, id))
	}

	/** How many club documents and announcements link a document. */
	async links(tx: Tx, id: number): Promise<{ staticDocuments: number; announcements: number }> {
		const [statics] = await tx
			.select({ n: count() })
			.from(staticDocument)
			.where(eq(staticDocument.documentId, id))
		const [news] = await tx
			.select({ n: count() })
			.from(announcementDocuments)
			.where(eq(announcementDocuments.documentId, id))
		return { staticDocuments: statics?.n ?? 0, announcements: news?.n ?? 0 }
	}

	// ── Club document codes and the documents filling them ──

	/** The club document codes by name, matching a name or code, each with its document. */
	async slots(filter: { q?: string }, paging: Paging) {
		const where = filter.q
			? or(
					like(clubDocumentCode.displayName, containing(filter.q)),
					like(clubDocumentCode.code, containing(filter.q)),
				)
			: undefined
		const rows = await this.slotQuery()
			.where(where)
			.orderBy(asc(clubDocumentCode.displayName))
			.limit(paging.pageSize)
			.offset(paging.offset)
		const [counted] = await this.drizzle.db
			.select({ n: count() })
			.from(clubDocumentCode)
			.where(where)
		return { rows: rows.map(toSlotRow), total: counted?.n ?? 0 }
	}

	async slot(code: string) {
		const [row] = await this.slotQuery().where(eq(clubDocumentCode.code, code))
		return row ? toSlotRow(row) : undefined
	}

	private slotQuery() {
		return this.drizzle.db
			.select({
				code: clubDocumentCode,
				staticDocumentId: staticDocument.id,
				document,
				eventType: event.eventType,
			})
			.from(clubDocumentCode)
			.leftJoin(staticDocument, eq(staticDocument.code, clubDocumentCode.code))
			.leftJoin(document, eq(document.id, staticDocument.documentId))
			.leftJoin(event, eq(event.id, document.eventId))
	}

	async codes(): Promise<ClubDocumentCodeRow[]> {
		return this.drizzle.db
			.select()
			.from(clubDocumentCode)
			.orderBy(asc(clubDocumentCode.displayName))
	}

	async lockCode(tx: Tx, code: string): Promise<ClubDocumentCodeRow | undefined> {
		const [row] = await tx
			.select()
			.from(clubDocumentCode)
			.where(eq(clubDocumentCode.code, code))
			.for("update")
		return row
	}

	async updateCode(
		tx: Tx,
		id: number,
		values: Pick<ClubDocumentCodeRow, "displayName" | "location">,
	): Promise<void> {
		await tx.update(clubDocumentCode).set(values).where(eq(clubDocumentCode.id, id))
	}

	async codeExists(tx: Tx, code: string): Promise<boolean> {
		const [row] = await tx
			.select({ id: clubDocumentCode.id })
			.from(clubDocumentCode)
			.where(eq(clubDocumentCode.code, code))
		return row !== undefined
	}

	async staticDocuments(): Promise<
		{ staticDocument: StaticDocumentRow; document: DocumentWithEvent }[]
	> {
		const rows = await this.drizzle.db
			.select({ staticDocument, document, eventType: event.eventType })
			.from(staticDocument)
			.innerJoin(document, eq(document.id, staticDocument.documentId))
			.leftJoin(event, eq(event.id, document.eventId))
			.orderBy(asc(staticDocument.code))
		return rows.map((r) => ({
			staticDocument: r.staticDocument,
			document: { document: r.document, eventType: r.eventType },
		}))
	}

	async lockStatic(tx: Tx, id: number): Promise<StaticDocumentRow | undefined> {
		const [row] = await tx
			.select()
			.from(staticDocument)
			.where(eq(staticDocument.id, id))
			.for("update")
		return row
	}

	async lockStaticByCode(tx: Tx, code: string): Promise<StaticDocumentRow | undefined> {
		const [row] = await tx
			.select()
			.from(staticDocument)
			.where(eq(staticDocument.code, code))
			.for("update")
		return row
	}

	async insertStatic(tx: Tx, code: string, documentId: number): Promise<number> {
		const [result] = await tx.insert(staticDocument).values({ code, documentId })
		return Number(result.insertId)
	}

	async updateStatic(tx: Tx, id: number, documentId: number): Promise<void> {
		await tx.update(staticDocument).set({ documentId }).where(eq(staticDocument.id, id))
	}

	async deleteStatic(tx: Tx, id: number): Promise<void> {
		await tx.delete(staticDocument).where(eq(staticDocument.id, id))
	}
}
