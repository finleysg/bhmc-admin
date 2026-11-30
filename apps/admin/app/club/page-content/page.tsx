import type { Page, PageContent } from "@repo/domain/types"

import { DataTable, ListFilters, ListPage } from "@/components/list"
import {
	apiListQuery,
	detailHref,
	listHref,
	parseListParams,
	type SearchParams,
} from "@/lib/list-params"
import { apiGet } from "@/lib/server-api"

const BASE = "/club/page-content"

/** The titled text blocks on public pages. Each has a fixed key, so there is no "New". */
export default async function PageContentsPage({
	searchParams,
}: {
	searchParams: Promise<SearchParams>
}) {
	const params = parseListParams(await searchParams, [])
	const page = await apiGet<Page<PageContent>>(`/page-content${apiListQuery(params)}`)
	const here = listHref(BASE, params)

	return (
		<ListPage
			title="Page content"
			description="Text blocks shown on public pages, such as membership and contact."
			filters={
				<ListFilters
					q={params.q}
					values={params.filters}
					searchLabel="Search page content"
					searchPlaceholder="Key, title, or text"
				/>
			}
			page={page}
			basePath={BASE}
			params={params}
			emptyMessage="No page content matches."
		>
			<DataTable
				rows={page.items}
				rowKey={(c) => c.id}
				rowHref={(c) => detailHref(`${BASE}/${c.id}`, here)}
				columns={[
					{ header: "Key", cell: (c) => c.key },
					{ header: "Title", cell: (c) => c.title ?? "—" },
				]}
			/>
		</ListPage>
	)
}
