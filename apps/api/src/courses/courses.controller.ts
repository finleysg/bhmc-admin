import {
	Body,
	Controller,
	Get,
	Inject,
	Param,
	ParseIntPipe,
	Patch,
	Post,
	Query,
} from "@nestjs/common"
import type { CourseRecord, Page } from "@repo/domain/types"

import { Audit, type AuditContext } from "../audit"
import { EventAdmin } from "../auth"
import { parsePaging, searchTerm } from "../common"

import { CourseRecordsService } from "./course-records.service"

/** Courses, with their names and colors (Event Admin). `GET /courses` is the event setup page's list. */
@Controller("course-records")
@EventAdmin()
export class CoursesController {
	constructor(@Inject(CourseRecordsService) private readonly service: CourseRecordsService) {}

	@Get()
	list(
		@Query() query: { q?: string; page?: string; pageSize?: string },
	): Promise<Page<CourseRecord>> {
		return this.service.list({ q: searchTerm(query.q) }, parsePaging(query))
	}

	@Get(":id")
	get(@Param("id", ParseIntPipe) id: number): Promise<CourseRecord> {
		return this.service.get(id)
	}

	@Post()
	create(@Body() body: unknown, @Audit() audit: AuditContext): Promise<CourseRecord> {
		return this.service.create(body ?? {}, audit)
	}

	@Patch(":id")
	update(
		@Param("id", ParseIntPipe) id: number,
		@Body() body: unknown,
		@Audit() audit: AuditContext,
	): Promise<CourseRecord> {
		return this.service.update(id, body ?? {}, audit)
	}
}
