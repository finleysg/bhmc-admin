import { and, asc, count, eq, inArray, like, sql } from "drizzle-orm"
import type { MySql2Database } from "drizzle-orm/mysql2"

import { Inject, Injectable } from "@nestjs/common"

import { containing, type Paging } from "../common"
import {
	course,
	CourseFull,
	CourseWithHoles,
	DrizzleService,
	eventCourses,
	hole,
	tee,
	type CourseRow,
	type HoleRow,
	type TeeRow,
} from "../database"

type Tx = MySql2Database

@Injectable()
export class CoursesRepository {
	constructor(@Inject(DrizzleService) private drizzle: DrizzleService) {}

	// Courses
	async findCourseByGgId(ggId: string): Promise<CourseRow | null> {
		const [c] = await this.drizzle.db.select().from(course).where(eq(course.ggId, ggId)).limit(1)
		return c ?? null
	}

	async findCourseByName(name: string): Promise<CourseRow | null> {
		const [c] = await this.drizzle.db
			.select()
			.from(course)
			.where(sql`lower(${course.name}) = lower(${name})`)
			.limit(1)
		return c ?? null
	}

	async findCoursesByEventId(eventId: number): Promise<CourseRow[]> {
		const courseData = await this.drizzle.db
			.select({
				course: course,
			})
			.from(eventCourses)
			.leftJoin(course, eq(eventCourses.courseId, course.id))
			.where(eq(eventCourses.eventId, eventId))

		const courseRows = courseData
			.filter((c): c is { course: CourseRow } => c.course !== null)
			.map((c) => c.course)

		return courseRows
	}

	async findCourseFullById(courseId: number): Promise<CourseFull> {
		const results = await this.drizzle.db
			.select({
				course,
				tee,
				hole,
			})
			.from(course)
			.innerJoin(tee, eq(course.id, tee.courseId))
			.innerJoin(hole, eq(course.id, hole.courseId))
			.where(eq(course.id, courseId))

		if (results.length === 0) throw new Error(`No course found with id ${courseId}`)

		const teeMap = new Map<number, TeeRow>()
		const holeMap = new Map<number, HoleRow>()

		for (const result of results) {
			teeMap.set(result.tee.id, result.tee)
			holeMap.set(result.hole.id, result.hole)
		}

		const courseFull: CourseFull = {
			...results[0].course,
			tees: Array.from(teeMap.values()),
			holes: Array.from(holeMap.values()),
		}

		return courseFull
	}

	async findCourseWithHolesById(courseId: number): Promise<CourseWithHoles> {
		const results = await this.drizzle.db
			.select({
				course,
				hole,
			})
			.from(course)
			.innerJoin(hole, eq(course.id, hole.courseId))
			.where(eq(course.id, courseId))

		if (results.length === 0) throw new Error(`No course found with id ${courseId}`)

		const courseRecord = results[0].course as CourseWithHoles
		courseRecord.holes = results.map((r) => r.hole)

		return courseRecord
	}

	async findHoleRowsByCourseId(courseId: number): Promise<HoleRow[]> {
		return this.drizzle.db.select().from(hole).where(eq(hole.courseId, courseId))
	}

	async findTeeRowsByCourseId(courseId: number): Promise<TeeRow[]> {
		return this.drizzle.db.select().from(tee).where(eq(tee.courseId, courseId))
	}

	async findTeeRowByGgId(ggId: string): Promise<TeeRow | null> {
		const [t] = await this.drizzle.db.select().from(tee).where(eq(tee.ggId, ggId)).limit(1)
		return t ?? null
	}

	// Admin (courses.controller)

	/** Courses by name, matching part of a name. */
	async courses(
		filter: { q?: string },
		paging: Paging,
	): Promise<{ rows: CourseRow[]; total: number }> {
		const where = filter.q ? like(course.name, containing(filter.q)) : undefined
		const rows = await this.drizzle.db
			.select()
			.from(course)
			.where(where)
			.orderBy(asc(course.name))
			.limit(paging.pageSize)
			.offset(paging.offset)
		const [counted] = await this.drizzle.db.select({ n: count() }).from(course).where(where)
		return { rows, total: counted?.n ?? 0 }
	}

	async findCourse(id: number): Promise<CourseRow | undefined> {
		const [row] = await this.drizzle.db.select().from(course).where(eq(course.id, id))
		return row
	}

	async teesOfCourses(courseIds: number[]): Promise<TeeRow[]> {
		if (courseIds.length === 0) return []
		return this.drizzle.db
			.select()
			.from(tee)
			.where(inArray(tee.courseId, courseIds))
			.orderBy(asc(tee.name))
	}

	async lockCourse(tx: Tx, id: number): Promise<CourseRow | undefined> {
		const [row] = await tx.select().from(course).where(eq(course.id, id)).for("update")
		return row
	}

	async courseNamed(tx: Tx, name: string): Promise<CourseRow | undefined> {
		const [row] = await tx.select().from(course).where(eq(course.name, name))
		return row
	}

	async insertCourse(tx: Tx, values: Omit<CourseRow, "id">): Promise<number> {
		const [result] = await tx.insert(course).values(values)
		return Number(result.insertId)
	}

	async updateCourse(
		tx: Tx,
		id: number,
		values: Pick<CourseRow, "name" | "numberOfHoles" | "color">,
	): Promise<void> {
		await tx.update(course).set(values).where(eq(course.id, id))
	}

	async updateTeeColor(tx: Tx, id: number, color: string | null): Promise<void> {
		await tx.update(tee).set({ color }).where(eq(tee.id, id))
	}

	// Update methods
	async updateCourseGgId(courseId: number, ggId: string): Promise<void> {
		await this.drizzle.db.update(course).set({ ggId }).where(eq(course.id, courseId))
	}

	async upsertTee(courseId: number, name: string, ggId: string): Promise<void> {
		const [existing] = await this.drizzle.db
			.select()
			.from(tee)
			.where(and(eq(tee.courseId, courseId), eq(tee.name, name)))
			.limit(1)

		if (existing) {
			await this.drizzle.db.update(tee).set({ ggId }).where(eq(tee.id, existing.id))
		} else {
			await this.drizzle.db.insert(tee).values({ courseId, name, ggId })
		}
	}

	async upsertHole(courseId: number, holeNumber: number, par: number): Promise<void> {
		const [existing] = await this.drizzle.db
			.select()
			.from(hole)
			.where(and(eq(hole.courseId, courseId), eq(hole.holeNumber, holeNumber)))
			.limit(1)

		if (existing) {
			await this.drizzle.db.update(hole).set({ par }).where(eq(hole.id, existing.id))
		} else {
			await this.drizzle.db.insert(hole).values({ courseId, holeNumber, par })
		}
	}
}
