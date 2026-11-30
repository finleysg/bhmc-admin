import type { BoardMember, Page } from "@repo/domain/types"

import { DataTable, ListFilters, ListPage } from "@/components/list"
import {
	apiListQuery,
	detailHref,
	listHref,
	parseListParams,
	type SearchParams,
} from "@/lib/list-params"
import { apiGet } from "@/lib/server-api"

const BASE = "/club/board"

/** Board members, shown on the public contact page and in the member directory. */
export default async function BoardPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
	const params = parseListParams(await searchParams)
	const page = await apiGet<Page<BoardMember>>(`/board-members${apiListQuery(params)}`)
	const here = listHref(BASE, params)

	return (
		<ListPage
			title="Board members"
			description="Shown on the public contact page. Document library access is the Board role, set on each player."
			newHref={`${BASE}/new`}
			newLabel="Add board member"
			filters={
				<ListFilters
					q={params.q}
					values={params.filters}
					searchLabel="Search board members"
					searchPlaceholder="Name or role"
				/>
			}
			page={page}
			basePath={BASE}
			params={params}
			emptyMessage="No board members match."
		>
			<DataTable
				rows={page.items}
				rowKey={(m) => m.id}
				rowHref={(m) => detailHref(`${BASE}/${m.id}`, here)}
				columns={[
					{ header: "Name", cell: (m) => `${m.player.firstName} ${m.player.lastName}` },
					{ header: "Role", cell: (m) => m.role },
					{ header: "Term through", cell: (m) => m.termExpires },
				]}
			/>
		</ListPage>
	)
}
