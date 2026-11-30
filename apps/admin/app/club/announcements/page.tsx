import {
	ANNOUNCEMENT_STATUSES,
	ANNOUNCEMENT_VISIBILITY,
	type Announcement,
	type Page,
} from "@repo/domain/types"

import { DataTable, ListFilters, ListPage } from "@/components/list"
import { formatClubDateTime } from "@/lib/club-time"
import {
	apiListQuery,
	detailHref,
	listHref,
	parseListParams,
	type SearchParams,
} from "@/lib/list-params"
import { apiGet } from "@/lib/server-api"

import { announcementStatus } from "./announcement-helpers"

const BASE = "/club/announcements"

/** News items on the public home page, latest start first. */
export default async function AnnouncementsPage({
	searchParams,
}: {
	searchParams: Promise<SearchParams>
}) {
	const params = parseListParams(await searchParams, ["status"])
	const page = await apiGet<Page<Announcement>>(`/announcements${apiListQuery(params)}`)
	const here = listHref(BASE, params)

	return (
		<ListPage
			title="Announcements"
			description="News on the public home page, shown between its start and stop times."
			newHref={`${BASE}/new`}
			newLabel="New announcement"
			filters={
				<ListFilters
					q={params.q}
					values={params.filters}
					searchLabel="Search announcements"
					searchPlaceholder="Title or text"
					selects={[
						{
							name: "status",
							label: "Status",
							allLabel: "Any status",
							options: Object.entries(ANNOUNCEMENT_STATUSES).map(([value, label]) => ({
								value,
								label,
							})),
						},
					]}
				/>
			}
			page={page}
			basePath={BASE}
			params={params}
			emptyMessage="No announcements match."
		>
			<DataTable
				rows={page.items}
				rowKey={(a) => a.id}
				rowHref={(a) => detailHref(`${BASE}/${a.id}`, here)}
				columns={[
					{ header: "Title", cell: (a) => a.title },
					{ header: "Status", cell: (a) => announcementStatus(a) },
					{ header: "Starts", cell: (a) => formatClubDateTime(a.starts), hideBelow: "md" },
					{ header: "Stops", cell: (a) => formatClubDateTime(a.expires), hideBelow: "md" },
					{
						header: "Shown to",
						cell: (a) => ANNOUNCEMENT_VISIBILITY[a.visibility],
						hideBelow: "lg",
					},
				]}
			/>
		</ListPage>
	)
}
