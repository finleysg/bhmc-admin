import { notFound } from "next/navigation"

import type { InspectorSearchResult, Page } from "@repo/domain/types"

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

/** Registration Inspector: the event's registrations, newest first; each opens its diagnosis. */
export default async function InspectorPage({
	params,
	searchParams,
}: {
	params: Promise<{ eventId: string }>
	searchParams: Promise<SearchParams>
}) {
	const eventId = Number((await params).eventId)
	if (!Number.isInteger(eventId)) notFound()
	const base = `/events/${eventId}/inspector`
	const list = parseListParams(await searchParams)
	const page = await apiGet<Page<InspectorSearchResult>>(
		`/registration-inspector/events/${eventId}/registrations${apiListQuery(list)}`,
	)
	const here = listHref(base, list)

	return (
		<ListPage
			title="Registration Inspector"
			description="The event's registrations, newest first. Open one to check its slots, fees, payments, and refunds against Stripe."
			filters={
				<ListFilters
					q={list.q}
					values={list.filters}
					searchLabel="Search registrations"
					searchPlaceholder="Player name, GHIN, or email"
				/>
			}
			page={page}
			basePath={base}
			params={list}
			emptyMessage={list.q ? "No registrations match." : "This event has no registrations."}
		>
			<DataTable
				rows={page.items}
				rowKey={(r) => r.registrationId}
				rowHref={(r) => detailHref(`${base}/${r.registrationId}`, here)}
				columns={[
					{
						header: "Players",
						cell: (r) => (r.players.length ? r.players.join(", ") : "No players on slots"),
					},
					{ header: "Signed up by", cell: (r) => r.signedUpBy, hideBelow: "md" },
					{ header: "Signed up", cell: (r) => formatClubDateTime(r.createdDate), hideBelow: "sm" },
					{ header: "Registration", cell: (r) => r.registrationId, hideBelow: "lg" },
				]}
			/>
		</ListPage>
	)
}
