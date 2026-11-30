import { Body, Controller, Get, Inject, Param, ParseIntPipe, Patch, Query } from "@nestjs/common"
import type { ContactMessage, Page, PageContent } from "@repo/domain/types"

import { Audit, type AuditContext } from "../audit"
import { ClubAdmin } from "../auth"
import { parsePaging, searchTerm } from "../common"

import { ContentService } from "./content.service"

type ListQuery = { q?: string; page?: string; pageSize?: string }

/** The titled markdown blocks on public pages (Club Admin). Edit only: the keys are fixed. */
@Controller("page-content")
@ClubAdmin()
export class PageContentController {
	constructor(@Inject(ContentService) private readonly service: ContentService) {}

	@Get()
	list(@Query() query: ListQuery): Promise<Page<PageContent>> {
		return this.service.pageContents({ q: searchTerm(query.q) }, parsePaging(query))
	}

	@Get(":id")
	get(@Param("id", ParseIntPipe) id: number): Promise<PageContent> {
		return this.service.pageContent(id)
	}

	@Patch(":id")
	update(
		@Param("id", ParseIntPipe) id: number,
		@Body() body: unknown,
		@Audit() audit: AuditContext,
	): Promise<PageContent> {
		return this.service.updatePageContent(id, body ?? {}, audit)
	}
}

/** Messages sent from the public contact form, newest first (Club Admin, read-only). */
@Controller("contact-messages")
@ClubAdmin()
export class ContactMessagesController {
	constructor(@Inject(ContentService) private readonly service: ContentService) {}

	@Get()
	list(@Query() query: ListQuery): Promise<Page<ContactMessage>> {
		return this.service.contactMessages({ q: searchTerm(query.q) }, parsePaging(query))
	}

	@Get(":id")
	get(@Param("id", ParseIntPipe) id: number): Promise<ContactMessage> {
		return this.service.contactMessage(id)
	}
}
