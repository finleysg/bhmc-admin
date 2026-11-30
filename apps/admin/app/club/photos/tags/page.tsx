import type { Page, TagUsage } from "@repo/domain/types"

import { DataTable, ListFilters, ListPage } from "@/components/list"
import {
	apiListQuery,
	detailHref,
	listHref,
	parseListParams,
	type SearchParams,
} from "@/lib/list-params"
import { apiGet } from "@/lib/server-api"

import { tagUses } from "./tag-uses"

const BASE = "/club/photos/tags"

/** Photo tags: add, rename, and delete the unused ones. */
export default async function PhotoTagsPage({
	searchParams,
}: {
	searchParams: Promise<SearchParams>
}) {
	const params = parseListParams(await searchParams)
	const page = await apiGet<Page<TagUsage>>(`/tags${apiListQuery(params)}`)
	const here = listHref(BASE, params)

	return (
		<ListPage
			title="Photo tags"
			description="Tags group photos in the gallery. An event's photo tag is set in its workspace."
			newHref={`${BASE}/new`}
			newLabel="New tag"
			filters={
				<ListFilters
					q={params.q}
					values={params.filters}
					searchLabel="Search tags"
					searchPlaceholder="Tag name"
				/>
			}
			page={page}
			basePath={BASE}
			params={params}
			emptyMessage="No tags match."
		>
			<DataTable
				rows={page.items}
				rowKey={(tag) => tag.id}
				rowHref={(tag) => detailHref(`${BASE}/${tag.id}`, here)}
				columns={[
					{ header: "Tag", cell: (tag) => tag.name },
					{ header: "Used by", cell: (tag) => tagUses(tag) },
				]}
			/>
		</ListPage>
	)
}
