import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from "@nestjs/common"
import type { ContactMessage, Page, PageContent } from "@repo/domain/types"
import { z } from "zod"

import { AuditService, type AuditContext } from "../audit"
import {
	fromMysqlDatetime,
	keepLineEndings,
	parseBody,
	toMysqlDatetime,
	toPage,
	type Paging,
} from "../common"
import { DrizzleService, type ContactMessageRow, type PageContentRow } from "../database"
import { MailService } from "../mail/mail.service"
import { PublicSiteService } from "../public-site"

import { ContentRepository } from "./content.repository"
import { TurnstileService } from "./turnstile.service"

/** A blank title clears it; the key is fixed because public pages look content up by key. */
const pageContentUpdate = z.object({
	title: z
		.string()
		.trim()
		.max(120)
		.transform((v) => v || null)
		.nullable()
		.optional(),
	content: z.string().trim().min(1).optional(),
})

/**
 * A message from the public contact form. `website` is a honeypot: the form hides it, so only
 * bots fill it in. `turnstileToken` is the Cloudflare Turnstile widget's answer.
 */
const contactMessageInput = z.object({
	fullName: z.string().trim().min(1).max(100),
	email: z.string().trim().max(254).pipe(z.email()),
	messageText: z.string().trim().min(1).max(5000),
	website: z.string().optional(),
	turnstileToken: z.string().min(1),
})

/** The officers every contact message goes to. */
const OFFICERS = [
	"president@bhmc.org",
	"vice-president@bhmc.org",
	"secretary@bhmc.org",
	"treasurer@bhmc.org",
]

const toPageContent = (row: PageContentRow): PageContent => ({
	id: row.id,
	key: row.key,
	title: row.title,
	content: row.content,
})

const toContactMessage = (row: ContactMessageRow): ContactMessage => ({
	id: row.id,
	fullName: row.fullName,
	email: row.email,
	messageText: row.messageText,
	messageDate: fromMysqlDatetime(row.messageDate),
})

const PUBLIC_TAGS = ["page-content"]

/**
 * Page content (the titled markdown blocks on public pages) and the messages sent from the
 * contact form (Club Admin). Page content writes moved here from Django; the audit record
 * replaces Django's history table. Contact messages arrive from the public form (moved here from
 * Django), which a honeypot, Turnstile, and a rate limit protect; each is saved and emailed to the
 * officers.
 */
@Injectable()
export class ContentService {
	private readonly logger = new Logger(ContentService.name)

	constructor(
		@Inject(DrizzleService) private readonly drizzle: DrizzleService,
		@Inject(ContentRepository) private readonly repository: ContentRepository,
		@Inject(AuditService) private readonly audit: AuditService,
		@Inject(PublicSiteService) private readonly publicSite: PublicSiteService,
		@Inject(MailService) private readonly mail: MailService,
		@Inject(TurnstileService) private readonly turnstile: TurnstileService,
	) {}

	async pageContents(filter: { q?: string }, paging: Paging): Promise<Page<PageContent>> {
		const { rows, total } = await this.repository.pageContents(filter, paging)
		return toPage(rows.map(toPageContent), total, paging)
	}

	async pageContent(id: number): Promise<PageContent> {
		const row = await this.repository.pageContent(id)
		if (!row) throw new NotFoundException(`Page content ${id} not found`)
		return toPageContent(row)
	}

	/** Changes a page content's title or text. Keys can't be added, changed, or removed. */
	async updatePageContent(id: number, body: unknown, context: AuditContext): Promise<PageContent> {
		const changes = parseBody(pageContentUpdate, body)
		const wrote = await this.drizzle.db.transaction(async (tx) => {
			const row = await this.repository.lockPageContent(tx, id)
			if (!row) throw new NotFoundException(`Page content ${id} not found`)
			const before = { title: row.title, content: row.content }
			const after = { ...before, ...changes }
			after.content = keepLineEndings(before.content, after.content)
			const wrote = await this.audit.record(tx, context, {
				operation: "page-content.update",
				entityType: "page_content",
				entityId: id,
				before,
				after,
			})
			if (wrote) await this.repository.updatePageContent(tx, id, after)
			return wrote
		})
		if (wrote) await this.publicSite.revalidate(PUBLIC_TAGS)
		return this.pageContent(id)
	}

	async contactMessages(filter: { q?: string }, paging: Paging): Promise<Page<ContactMessage>> {
		const { rows, total } = await this.repository.contactMessages(filter, paging)
		return toPage(rows.map(toContactMessage), total, paging)
	}

	async contactMessage(id: number): Promise<ContactMessage> {
		const row = await this.repository.contactMessage(id)
		if (!row) throw new NotFoundException(`Contact message ${id} not found`)
		return toContactMessage(row)
	}

	/**
	 * Saves a contact form message and emails it to the officers. A filled-in honeypot is
	 * answered as if sent, so the bot learns nothing, but nothing is saved or sent.
	 */
	async sendContactMessage(body: unknown, remoteIp: string | undefined): Promise<void> {
		const { website, turnstileToken, ...message } = parseBody(contactMessageInput, body)
		if (website) {
			this.logger.warn(`Dropped a contact message with the honeypot filled in (${remoteIp})`)
			return
		}
		if (!(await this.turnstile.verify(turnstileToken, remoteIp))) {
			throw new BadRequestException("Please complete the verification and try again")
		}
		await this.repository.insertContactMessage({
			...message,
			messageDate: toMysqlDatetime(new Date().toISOString()),
		})
		await this.mail.sendContactMessage(OFFICERS, message)
	}
}
