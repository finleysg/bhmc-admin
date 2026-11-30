import type { ClubDocumentSlot, Page } from "@repo/domain/types"

import { documentFileName } from "@/lib/documents"
import { DataTable, ListFilters, ListPage } from "@/components/list"
import {
	apiListQuery,
	detailHref,
	listHref,
	parseListParams,
	type SearchParams,
} from "@/lib/list-params"
import { apiGet } from "@/lib/server-api"

const BASE = "/club/documents"

/** The fixed club documents (bylaws, Dam Cup, points...) that the public site links to. */
export default async function ClubDocumentsPage({
	searchParams,
}: {
	searchParams: Promise<SearchParams>
}) {
	const params = parseListParams(await searchParams)
	const page = await apiGet<Page<ClubDocumentSlot>>(`/club-document-codes${apiListQuery(params)}`)
	const here = listHref(BASE, params)

	return (
		<ListPage
			title="Club documents"
			description="Each code is a fixed spot on the public site. Open one to upload or replace its document."
			filters={
				<ListFilters
					q={params.q}
					values={params.filters}
					searchLabel="Search club documents"
					searchPlaceholder="Name or code"
				/>
			}
			page={page}
			basePath={BASE}
			params={params}
			emptyMessage="No club documents match."
		>
			<DataTable
				rows={page.items}
				rowKey={(slot) => slot.code}
				rowHref={(slot) => detailHref(`${BASE}/${slot.code}`, here)}
				columns={[
					{ header: "Document", cell: (slot) => slot.displayName },
					{ header: "Code", cell: (slot) => slot.code },
					{ header: "Location", cell: (slot) => slot.location || "—", hideBelow: "md" },
					{
						header: "Current file",
						cell: (slot) => (slot.document ? documentFileName(slot.document) : "No document"),
						className: "max-w-64 truncate",
					},
				]}
			/>
		</ListPage>
	)
}
