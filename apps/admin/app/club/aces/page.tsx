import type { Ace, Page } from "@repo/domain/types"

import { DataTable, ListFilters, ListPage } from "@/components/list"
import {
	apiListQuery,
	detailHref,
	listHref,
	parseListParams,
	type SearchParams,
} from "@/lib/list-params"
import { apiGet } from "@/lib/server-api"

import { formatShotDate, seasonOptions } from "./components/ace-format"

const BASE = "/club/aces"

/**
 * Holes in one, shown on the public home page and in the member directory. This list, its
 * detail page, and its /new page are the reference implementation of ADR 0008.
 */
export default async function AcesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
	const params = parseListParams(await searchParams, ["season"])
	const page = await apiGet<Page<Ace>>(`/aces${apiListQuery(params)}`)
	const here = listHref(BASE, params)

	return (
		<ListPage
			title="Aces"
			description="Holes in one, newest first."
			newHref={`${BASE}/new`}
			newLabel="Add ace"
			filters={
				<ListFilters
					q={params.q}
					values={params.filters}
					searchLabel="Search aces"
					searchPlaceholder="Player or hole"
					selects={[
						{ name: "season", label: "Season", allLabel: "All seasons", options: seasonOptions() },
					]}
				/>
			}
			page={page}
			basePath={BASE}
			params={params}
			emptyMessage="No aces match."
		>
			<DataTable
				rows={page.items}
				rowKey={(ace) => ace.id}
				rowHref={(ace) => detailHref(`${BASE}/${ace.id}`, here)}
				columns={[
					{ header: "Player", cell: (ace) => `${ace.player.firstName} ${ace.player.lastName}` },
					{ header: "Season", cell: (ace) => ace.season },
					{ header: "Hole", cell: (ace) => ace.holeName },
					{ header: "Date", cell: (ace) => formatShotDate(ace.shotDate), hideBelow: "sm" },
				]}
			/>
		</ListPage>
	)
}
