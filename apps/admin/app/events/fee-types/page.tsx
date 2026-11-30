import {
	FeeRestrictionChoices,
	type FeeTypeUsage,
	type Page,
	PayoutTypeChoices,
} from "@repo/domain/types"

import { DataTable, ListFilters, ListPage } from "@/components/list"
import {
	apiListQuery,
	detailHref,
	listHref,
	parseListParams,
	type SearchParams,
} from "@/lib/list-params"
import { apiGet } from "@/lib/server-api"

import { appliesTo } from "./applies-to"

const BASE = "/events/fee-types"

/** The kinds of event fee that events choose from on their Fees tab (Event Admin). */
export default async function FeeTypesPage({
	searchParams,
}: {
	searchParams: Promise<SearchParams>
}) {
	const params = parseListParams(await searchParams, ["payout", "restriction"])
	const page = await apiGet<Page<FeeTypeUsage>>(`/fee-types${apiListQuery(params)}`)
	const here = listHref(BASE, params)

	return (
		<ListPage
			title="Fee types"
			description="Events add fees of these types on their Fees tab. A fee type's name shows on the public event page."
			newHref={`${BASE}/new`}
			newLabel="Add fee type"
			filters={
				<ListFilters
					q={params.q}
					values={params.filters}
					searchLabel="Search fee types"
					searchPlaceholder="Name or code"
					selects={[
						{
							name: "payout",
							label: "Payout",
							allLabel: "Any payout",
							options: Object.values(PayoutTypeChoices).map((v) => ({ value: v, label: v })),
						},
						{
							name: "restriction",
							label: "Applies to",
							allLabel: "Anyone",
							options: Object.values(FeeRestrictionChoices).map((v) => ({
								value: v,
								label: appliesTo(v),
							})),
						},
					]}
				/>
			}
			page={page}
			basePath={BASE}
			params={params}
			emptyMessage="No fee types match."
		>
			<DataTable
				rows={page.items}
				rowKey={(f) => f.id}
				rowHref={(f) => detailHref(`${BASE}/${f.id}`, here)}
				columns={[
					{ header: "Name", cell: (f) => f.name },
					{ header: "Code", cell: (f) => f.code },
					{ header: "Payout", cell: (f) => f.payout, hideBelow: "sm" },
					{ header: "Applies to", cell: (f) => appliesTo(f.restriction), hideBelow: "sm" },
					{
						header: "Used by",
						cell: (f) => (f.eventFees ? `${f.eventFees} event fees` : "Unused"),
						hideBelow: "md",
					},
				]}
			/>
		</ListPage>
	)
}
