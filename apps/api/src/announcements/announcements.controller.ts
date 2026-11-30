import {
	Body,
	Controller,
	Delete,
	Get,
	HttpCode,
	Inject,
	Param,
	ParseIntPipe,
	Patch,
	Post,
	Query,
} from "@nestjs/common"
import {
	ANNOUNCEMENT_STATUSES,
	type Announcement,
	type AnnouncementStatus,
	type Page,
} from "@repo/domain/types"

import { Audit, type AuditContext } from "../audit"
import { ClubAdmin } from "../auth"
import { parsePaging, searchTerm } from "../common"

import { AnnouncementsService } from "./announcements.service"

function statusParam(value: string | undefined): AnnouncementStatus | undefined {
	return value !== undefined && value in ANNOUNCEMENT_STATUSES
		? (value as AnnouncementStatus)
		: undefined
}

/** News items on the public home page (Club Admin). */
@Controller("announcements")
@ClubAdmin()
export class AnnouncementsController {
	constructor(@Inject(AnnouncementsService) private readonly service: AnnouncementsService) {}

	/** Latest start first; `status` is current, upcoming, or expired (paged, ADR 0008). */
	@Get()
	list(
		@Query() query: { q?: string; status?: string; page?: string; pageSize?: string },
	): Promise<Page<Announcement>> {
		return this.service.list(
			{ q: searchTerm(query.q), status: statusParam(query.status) },
			parsePaging(query),
		)
	}

	@Get(":id")
	get(@Param("id", ParseIntPipe) id: number): Promise<Announcement> {
		return this.service.get(id)
	}

	@Post()
	create(@Body() body: unknown, @Audit() audit: AuditContext): Promise<Announcement> {
		return this.service.create(body ?? {}, audit)
	}

	@Patch(":id")
	update(
		@Param("id", ParseIntPipe) id: number,
		@Body() body: unknown,
		@Audit() audit: AuditContext,
	): Promise<Announcement> {
		return this.service.update(id, body ?? {}, audit)
	}

	@Delete(":id")
	@HttpCode(204)
	delete(@Param("id", ParseIntPipe) id: number, @Audit() audit: AuditContext): Promise<void> {
		return this.service.delete(id, audit)
	}
}
