import { notFound } from "next/navigation"

import type { Player, PlayerAdminRoles } from "@repo/domain/types"

import { DetailPage } from "@/components/list"
import { Card, CardContent } from "@/components/shadcn/card"
import { returnPath, type SearchParams } from "@/lib/list-params"
import { apiGet, apiRequest } from "@/lib/server-api"

import { PlayerForm } from "../components/player-form"
import { PlayerRolesCard } from "../components/player-roles-card"

export default async function PlayerPage({
	params,
	searchParams,
}: {
	params: Promise<{ playerId: string }>
	searchParams: Promise<SearchParams>
}) {
	const id = Number((await params).playerId)
	if (!Number.isInteger(id)) notFound()
	const back = returnPath((await searchParams).returnTo, "/club/players")

	// Roles are optional: 409 means no login account, 403 means the viewer is not a superuser.
	const [player, roles] = await Promise.all([
		apiGet<Player>(`/registration/players/${id}`),
		apiRequest<PlayerAdminRoles>(`/players/${id}/roles`),
	])

	return (
		<DetailPage
			title={`${player.firstName} ${player.lastName}`}
			description={player.isMember ? "Member" : "Non-member"}
			backHref={back}
			backLabel="Players"
		>
			<Card>
				<CardContent>
					<PlayerForm player={player} />
				</CardContent>
			</Card>
			{roles.ok ? (
				<PlayerRolesCard playerId={id} current={roles.data} />
			) : (
				roles.status === 409 && <PlayerRolesCard playerId={id} current={null} />
			)}
		</DetailPage>
	)
}
