import type { DamCupResult, Page } from "@repo/domain/types"

import { DataTable, ListFilters, ListPage } from "@/components/list"
import {
	apiListQuery,
	detailHref,
	listHref,
	parseListParams,
	type SearchParams,
} from "@/lib/list-params"
import { apiGet } from "@/lib/server-api"

const BASE = "/club/dam-cup"

/** Dam Cup results, one per season, shown on the public Dam Cup page. */
export default async function DamCupPage({
	searchParams,
}: {
	searchParams: Promise<SearchParams>
}) {
	const params = parseListParams(await searchParams)
	const page = await apiGet<Page<DamCupResult>>(`/dam-cup${apiListQuery(params)}`)
	const here = listHref(BASE, params)

	return (
		<ListPage
			title="Dam Cup"
			description="One result per season. The standings document is a club document."
			newHref={`${BASE}/new`}
			newLabel="Add result"
			filters={
				<ListFilters
					q={params.q}
					values={params.filters}
					searchLabel="Search results"
					searchPlaceholder="Season or site"
				/>
			}
			page={page}
			basePath={BASE}
			params={params}
			emptyMessage="No results match."
		>
			<DataTable
				rows={page.items}
				rowKey={(r) => r.id}
				rowHref={(r) => detailHref(`${BASE}/${r.id}`, here)}
				columns={[
					{ header: "Season", cell: (r) => r.season },
					{ header: "Good Guys", cell: (r) => r.goodGuys, className: "tabular-nums" },
					{ header: "Bad Guys", cell: (r) => r.badGuys, className: "tabular-nums" },
					{ header: "Site", cell: (r) => r.site, hideBelow: "sm" },
				]}
			/>
		</ListPage>
	)
}
