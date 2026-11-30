import type { ContactMessage, Page } from "@repo/domain/types"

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

const BASE = "/club/contact-messages"

/** Messages sent from the public contact page, newest first. Read-only (ADR 0008). */
export default async function ContactMessagesPage({
	searchParams,
}: {
	searchParams: Promise<SearchParams>
}) {
	const params = parseListParams(await searchParams, [])
	const page = await apiGet<Page<ContactMessage>>(`/contact-messages${apiListQuery(params)}`)
	const here = listHref(BASE, params)

	return (
		<ListPage
			title="Contact messages"
			description="Sent from the contact page; each one was also emailed to the officers."
			filters={
				<ListFilters
					q={params.q}
					values={params.filters}
					searchLabel="Search messages"
					searchPlaceholder="Name, email, or text"
				/>
			}
			page={page}
			basePath={BASE}
			params={params}
			emptyMessage="No messages match."
		>
			<DataTable
				rows={page.items}
				rowKey={(m) => m.id}
				rowHref={(m) => detailHref(`${BASE}/${m.id}`, here)}
				columns={[
					{ header: "From", cell: (m) => m.fullName },
					{ header: "Sent", cell: (m) => formatClubDateTime(m.messageDate) },
					{
						header: "Message",
						// Takes the remaining width and truncates, instead of widening the table.
						cell: (m) => <span className="block truncate">{m.messageText}</span>,
						className: "w-full max-w-0",
						hideBelow: "md",
					},
				]}
			/>
		</ListPage>
	)
}
