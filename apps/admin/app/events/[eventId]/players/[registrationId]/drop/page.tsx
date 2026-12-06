import { redirect } from "next/navigation"

import type { EventGroup } from "@repo/domain/types"

import { DetailPage } from "@/components/list"
import { apiGet } from "@/lib/server-api"

import { groupParams } from "../components/group-params"
import { DropForm } from "../components/drop-form"

/** Drop players from the group, refunding their Stripe fees first. */
export default async function DropPlayersPage({
	params,
}: {
	params: Promise<{ eventId: string; registrationId: string }>
}) {
	const { eventId, registrationId } = groupParams(await params)
	const groupHref = `/events/${eventId}/players/${registrationId}`
	const group = await apiGet<EventGroup>(`/events/${eventId}/groups/${registrationId}`)
	const players = group.slots.filter((s) => s.playerId !== null)
	if (players.length === 0) redirect(groupHref)

	return (
		<DetailPage
			title="Drop players"
			description="Fees paid through Stripe are refunded before anyone is dropped; if a refund fails, nobody is. Fees paid another way are settled directly with the player."
			backHref={groupHref}
			backLabel="Group"
		>
			<DropForm eventId={eventId} registrationId={registrationId} players={players} />
		</DetailPage>
	)
}
