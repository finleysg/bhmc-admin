import { notFound } from "next/navigation"

import type { CourseRecord } from "@repo/domain/types"

import { DetailPage } from "@/components/list"
import { returnPath, type SearchParams } from "@/lib/list-params"
import { apiGet } from "@/lib/server-api"

import { updateCourse } from "../actions"
import { CourseForm } from "../components/course-form"

export default async function CoursePage({
	params,
	searchParams,
}: {
	params: Promise<{ courseId: string }>
	searchParams: Promise<SearchParams>
}) {
	const courseId = Number((await params).courseId)
	if (!Number.isInteger(courseId)) notFound()
	const back = returnPath((await searchParams).returnTo, "/events/courses")
	const course = await apiGet<CourseRecord>(`/course-records/${courseId}`)

	return (
		<DetailPage
			title={course.name}
			description="The name and colors show on public event pages and members' scorecards."
			backHref={back}
			backLabel="Courses"
		>
			<CourseForm
				course={course}
				action={updateCourse.bind(
					null,
					courseId,
					course.tees.map((t) => t.id),
				)}
			/>
		</DetailPage>
	)
}
