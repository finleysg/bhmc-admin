import { DetailPage } from "@/components/list"

import { createCourse } from "../actions"
import { CourseForm } from "../components/course-form"

export default function NewCoursePage() {
	return (
		<DetailPage
			title="Add course"
			description="Its holes and tees appear after you sync an event played on it with Golf Genius."
			backHref="/events/courses"
			backLabel="Courses"
		>
			<CourseForm action={createCourse} />
		</DetailPage>
	)
}
