import type { Page, Player } from "@repo/domain/types"

import { DataTable, ListFilters, ListPage } from "@/components/list"
import { Badge } from "@/components/shadcn/badge"
import {
	apiListQuery,
	detailHref,
	listHref,
	parseListParams,
	type SearchParams,
} from "@/lib/list-params"
import { apiGet } from "@/lib/server-api"

const BASE = "/club/players"

/**
 * Every player, by name. Players join through the public site's sign-up, so the list has no
 * "New" (ADR 0008).
 */
export default async function PlayersPage({
	searchParams,
}: {
	searchParams: Promise<SearchParams>
}) {
	const params = parseListParams(await searchParams, ["member"])
	const page = await apiGet<Page<Player>>(`/players${apiListQuery(params)}`)
	const here = listHref(BASE, params)

	return (
		<ListPage
			title="Players"
			description="Everyone with a player record: members and guests who signed up on the site."
			filters={
				<ListFilters
					q={params.q}
					values={params.filters}
					searchLabel="Search players"
					searchPlaceholder="Name, email, or GHIN"
					selects={[
						{
							name: "member",
							label: "Membership",
							allLabel: "Everyone",
							options: [
								{ value: "yes", label: "Members" },
								{ value: "no", label: "Non-members" },
							],
						},
					]}
				/>
			}
			page={page}
			basePath={BASE}
			params={params}
			emptyMessage="No players match."
		>
			<DataTable
				rows={page.items}
				rowKey={(p) => p.id}
				rowHref={(p) => detailHref(`${BASE}/${p.id}`, here)}
				columns={[
					{ header: "Name", cell: (p) => `${p.firstName} ${p.lastName}` },
					{ header: "Email", cell: (p) => p.email, hideBelow: "md" },
					{ header: "GHIN", cell: (p) => p.ghin ?? "—" },
					{ header: "Tee", cell: (p) => p.tee, hideBelow: "lg" },
					{
						header: "Member",
						cell: (p) =>
							p.isMember ? <Badge>Member</Badge> : <Badge variant="outline">Non-member</Badge>,
					},
				]}
			/>
		</ListPage>
	)
}
