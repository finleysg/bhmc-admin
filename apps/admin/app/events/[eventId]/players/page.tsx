import Link from "next/link"
import { notFound } from "next/navigation"

import type { EventPlayerRow, Page } from "@repo/domain/types"

import { DataTable, ListFilters, ListPage } from "@/components/list"
import {
	apiListQuery,
	detailHref,
	listHref,
	parseListParams,
	type SearchParams,
} from "@/lib/list-params"
import { apiGet } from "@/lib/server-api"

import { money, startLabel } from "./components/format"

/** Event player management: the event's players. Each opens its group, where changes are made. */
export default async function EventPlayersPage({
	params,
	searchParams,
}: {
	params: Promise<{ eventId: string }>
	searchParams: Promise<SearchParams>
}) {
	const eventId = Number((await params).eventId)
	if (!Number.isInteger(eventId)) notFound()
	const base = `/events/${eventId}/players`
	const list = parseListParams(await searchParams)
	const page = await apiGet<Page<EventPlayerRow>>(`/events/${eventId}/players${apiListQuery(list)}`)
	const here = listHref(base, list)

	return (
		<ListPage
			title="Players"
			description={
				<>
					Open a player&apos;s group to drop, move, replace, or swap players, or edit its notes.{" "}
					<Link href={`${base}/add`} className="text-primary hover:underline">
						Add players
					</Link>
				</>
			}
			filters={
				<ListFilters
					q={list.q}
					values={list.filters}
					searchLabel="Search players"
					searchPlaceholder="Name, GHIN, or email"
				/>
			}
			page={page}
			basePath={base}
			params={list}
			emptyMessage={list.q ? "No players match." : "No one is registered yet."}
		>
			<DataTable
				rows={page.items}
				rowKey={(p) => p.slotId}
				rowHref={(p) => detailHref(`${base}/${p.registrationId}`, here)}
				columns={[
					{ header: "Player", cell: (p) => p.playerName },
					{ header: "Start", cell: (p) => startLabel(p.courseName, p.start) },
					{ header: "Signed up by", cell: (p) => p.signedUpBy, hideBelow: "md" },
					{ header: "Paid", cell: (p) => money(p.paid), hideBelow: "sm" },
				]}
			/>
		</ListPage>
	)
}
