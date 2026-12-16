import { asc, count, desc, eq, like, or } from "drizzle-orm"
import type { MySql2Database } from "drizzle-orm/mysql2"

import { Inject, Injectable } from "@nestjs/common"

import {
	DrizzleService,
	contactMessage,
	pageContent,
	type ContactMessageRow,
	type PageContentRow,
} from "../database"
import { containing, type Paging } from "../common"

type Tx = MySql2Database

/** One page of rows and how many rows match in all. */
interface Rows<T> {
	rows: T[]
	total: number
}

/** Page content and contact messages. */
@Injectable()
export class ContentRepository {
	constructor(@Inject(DrizzleService) private readonly drizzle: DrizzleService) {}

	// ── Page content ──

	/** Page content by key, matching a key, title, or text. */
	async pageContents(filter: { q?: string }, paging: Paging): Promise<Rows<PageContentRow>> {
		const where = filter.q
			? or(
					like(pageContent.key, containing(filter.q)),
					like(pageContent.title, containing(filter.q)),
					like(pageContent.content, containing(filter.q)),
				)
			: undefined
		const rows = await this.drizzle.db
			.select()
			.from(pageContent)
			.where(where)
			.orderBy(asc(pageContent.key))
			.limit(paging.pageSize)
			.offset(paging.offset)
		const [counted] = await this.drizzle.db.select({ n: count() }).from(pageContent).where(where)
		return { rows, total: counted?.n ?? 0 }
	}

	async pageContent(id: number): Promise<PageContentRow | undefined> {
		const [row] = await this.drizzle.db.select().from(pageContent).where(eq(pageContent.id, id))
		return row
	}

	async lockPageContent(tx: Tx, id: number): Promise<PageContentRow | undefined> {
		const [row] = await tx.select().from(pageContent).where(eq(pageContent.id, id)).for("update")
		return row
	}

	async updatePageContent(
		tx: Tx,
		id: number,
		values: Pick<PageContentRow, "title" | "content">,
	): Promise<void> {
		await tx.update(pageContent).set(values).where(eq(pageContent.id, id))
	}

	// ── Contact messages ──

	/** Contact messages, newest first, matching a name, email, or text. */
	async contactMessages(filter: { q?: string }, paging: Paging): Promise<Rows<ContactMessageRow>> {
		const where = filter.q
			? or(
					like(contactMessage.fullName, containing(filter.q)),
					like(contactMessage.email, containing(filter.q)),
					like(contactMessage.messageText, containing(filter.q)),
				)
			: undefined
		const rows = await this.drizzle.db
			.select()
			.from(contactMessage)
			.where(where)
			.orderBy(desc(contactMessage.messageDate), desc(contactMessage.id))
			.limit(paging.pageSize)
			.offset(paging.offset)
		const [counted] = await this.drizzle.db.select({ n: count() }).from(contactMessage).where(where)
		return { rows, total: counted?.n ?? 0 }
	}

	async insertContactMessage(values: Omit<ContactMessageRow, "id">): Promise<void> {
		await this.drizzle.db.insert(contactMessage).values(values)
	}

	async contactMessage(id: number): Promise<ContactMessageRow | undefined> {
		const [row] = await this.drizzle.db
			.select()
			.from(contactMessage)
			.where(eq(contactMessage.id, id))
		return row
	}
}
