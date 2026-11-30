import { type Page, POLICY_TYPES, type Policy } from "@repo/domain/types"

import { DataTable, ListFilters, ListPage } from "@/components/list"
import {
	apiListQuery,
	detailHref,
	listHref,
	parseListParams,
	type SearchParams,
} from "@/lib/list-params"
import { apiGet } from "@/lib/server-api"

const BASE = "/club/policies"

/** Policies, local rules, and FAQs on the public policies page. */
export default async function PoliciesPage({
	searchParams,
}: {
	searchParams: Promise<SearchParams>
}) {
	const params = parseListParams(await searchParams, ["type"])
	const page = await apiGet<Page<Policy>>(`/policies${apiListQuery(params)}`)
	const here = listHref(BASE, params)
	const newHref = params.filters.type ? `${BASE}/new?type=${params.filters.type}` : `${BASE}/new`

	return (
		<ListPage
			title="Policies"
			description="Each policy appears under one tab of the public policies page."
			newHref={newHref}
			newLabel="New policy"
			filters={
				<ListFilters
					q={params.q}
					values={params.filters}
					searchLabel="Search policies"
					searchPlaceholder="Title or text"
					selects={[
						{
							name: "type",
							label: "Appears under",
							allLabel: "Every tab",
							options: Object.entries(POLICY_TYPES).map(([value, label]) => ({ value, label })),
						},
					]}
				/>
			}
			page={page}
			basePath={BASE}
			params={params}
			emptyMessage="No policies match."
		>
			<DataTable
				rows={page.items}
				rowKey={(p) => p.id}
				rowHref={(p) => detailHref(`${BASE}/${p.id}`, here)}
				columns={[
					{ header: "Title", cell: (p) => p.title },
					{ header: "Appears under", cell: (p) => POLICY_TYPES[p.policyType] },
				]}
			/>
		</ListPage>
	)
}
