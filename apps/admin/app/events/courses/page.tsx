import type { CourseRecord, Page } from "@repo/domain/types"

import { DataTable, ListFilters, ListPage } from "@/components/list"
import {
	apiListQuery,
	detailHref,
	listHref,
	parseListParams,
	type SearchParams,
} from "@/lib/list-params"
import { apiGet } from "@/lib/server-api"

import { ColorSwatch } from "./components/color-swatch"

const BASE = "/events/courses"

/** The courses that events are played on (Event Admin). */
export default async function CoursesPage({
	searchParams,
}: {
	searchParams: Promise<SearchParams>
}) {
	const params = parseListParams(await searchParams, [])
	const page = await apiGet<Page<CourseRecord>>(`/course-records${apiListQuery(params)}`)
	const here = listHref(BASE, params)

	return (
		<ListPage
			title="Courses"
			description="Events choose from these courses on their Courses tab. Golf Genius fills in each course's holes, pars, and tees."
			newHref={`${BASE}/new`}
			newLabel="Add course"
			filters={
				<ListFilters
					q={params.q}
					values={params.filters}
					searchLabel="Search courses"
					searchPlaceholder="Name"
				/>
			}
			page={page}
			basePath={BASE}
			params={params}
			emptyMessage="No courses match."
		>
			<DataTable
				rows={page.items}
				rowKey={(c) => c.id}
				rowHref={(c) => detailHref(`${BASE}/${c.id}`, here)}
				columns={[
					{ header: "Name", cell: (c) => c.name },
					{ header: "Holes", cell: (c) => c.numberOfHoles },
					{ header: "Color", cell: (c) => <ColorSwatch color={c.color} /> },
					{ header: "Tees", cell: (c) => c.tees.map((t) => t.name).join(", ") || "None" },
				]}
			/>
		</ListPage>
	)
}
