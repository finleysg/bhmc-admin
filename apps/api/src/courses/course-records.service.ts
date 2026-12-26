import {
	BadRequestException,
	ConflictException,
	Inject,
	Injectable,
	NotFoundException,
} from "@nestjs/common"
import type { CourseRecord, Page } from "@repo/domain/types"
import { z } from "zod"

import { AuditService, type AuditContext } from "../audit"
import { parseBody, toPage, type Paging } from "../common"
import { DrizzleService, type CourseRow, type TeeRow } from "../database"
import { EVENTS_TAG, PublicSiteService } from "../public-site"

import { CoursesRepository } from "./courses.repository"

const name = z.string().trim().min(1).max(100)
const numberOfHoles = z.union([z.literal(9), z.literal(18)])
const color = z
	.string()
	.regex(/^#[0-9a-f]{6}$/i)
	.nullable()

const courseFields = z.object({ name, numberOfHoles, color: color.default(null) })
const courseUpdate = z.object({
	name: name.optional(),
	numberOfHoles: numberOfHoles.optional(),
	color: color.optional(),
	tees: z.array(z.object({ id: z.int(), color })).default([]),
})

const values = (row: CourseRow) => ({
	name: row.name,
	numberOfHoles: row.numberOfHoles,
	color: row.color,
})

const teeColors = (tees: TeeRow[]) =>
	Object.fromEntries(tees.map((t) => [`${t.name} tee`, t.color]))

const toRecord = (row: CourseRow, tees: TeeRow[]): CourseRecord => ({
	id: row.id,
	...values(row),
	tees: tees
		.filter((t) => t.courseId === row.id)
		.map((t) => ({ id: t.id, name: t.name, color: t.color })),
})

/**
 * Courses and their colors (Event Admin). Holes, pars, and tees come from Golf Genius, which
 * finds a course by its name. Course names and colors show on the public event pages.
 */
@Injectable()
export class CourseRecordsService {
	constructor(
		@Inject(DrizzleService) private readonly drizzle: DrizzleService,
		@Inject(CoursesRepository) private readonly repository: CoursesRepository,
		@Inject(AuditService) private readonly audit: AuditService,
		@Inject(PublicSiteService) private readonly publicSite: PublicSiteService,
	) {}

	async list(filter: { q?: string }, paging: Paging): Promise<Page<CourseRecord>> {
		const { rows, total } = await this.repository.courses(filter, paging)
		const tees = await this.repository.teesOfCourses(rows.map((r) => r.id))
		return toPage(
			rows.map((r) => toRecord(r, tees)),
			total,
			paging,
		)
	}

	async get(courseId: number): Promise<CourseRecord> {
		const row = await this.repository.findCourse(courseId)
		if (!row) throw new NotFoundException(`Course ${courseId} not found`)
		return toRecord(row, await this.repository.teesOfCourses([courseId]))
	}

	async create(body: unknown, context: AuditContext): Promise<CourseRecord> {
		const fields = parseBody(courseFields, body)
		const courseId = await this.drizzle.db.transaction(async (tx) => {
			if (await this.repository.courseNamed(tx, fields.name)) {
				throw new ConflictException(`A course named ${fields.name} already exists`)
			}
			const courseId = await this.repository.insertCourse(tx, { ...fields, ggId: null })
			await this.audit.record(tx, context, {
				operation: "course.create",
				entityType: "course",
				entityId: courseId,
				before: {},
				after: fields,
			})
			return courseId
		})
		return this.get(courseId)
	}

	async update(courseId: number, body: unknown, context: AuditContext): Promise<CourseRecord> {
		const { tees: teeChanges, ...changes } = parseBody(courseUpdate, body)
		const wrote = await this.drizzle.db.transaction(async (tx) => {
			const row = await this.repository.lockCourse(tx, courseId)
			if (!row) throw new NotFoundException(`Course ${courseId} not found`)
			const other = changes.name && (await this.repository.courseNamed(tx, changes.name))
			if (other && other.id !== courseId) {
				throw new ConflictException(`A course named ${changes.name} already exists`)
			}

			const tees = await this.repository.teesOfCourses([courseId])
			const newColors = new Map(teeChanges.map((t) => [t.id, t.color]))
			if (teeChanges.some((t) => !tees.some((existing) => existing.id === t.id))) {
				throw new BadRequestException(`A tee is not one of ${row.name}'s`)
			}
			const oldTees = tees.filter((t) => newColors.has(t.id))
			const newTees = oldTees.map((t) => ({ ...t, color: newColors.get(t.id) ?? null }))

			const after = { ...values(row), ...changes }
			const wrote = await this.audit.record(tx, context, {
				operation: "course.update",
				entityType: "course",
				entityId: courseId,
				before: { ...values(row), ...teeColors(oldTees) },
				after: { ...after, ...teeColors(newTees) },
			})
			if (!wrote) return false
			await this.repository.updateCourse(tx, courseId, after)
			for (const t of newTees) await this.repository.updateTeeColor(tx, t.id, t.color)
			return true
		})
		if (wrote) await this.publicSite.revalidate([EVENTS_TAG])
		return this.get(courseId)
	}
}
