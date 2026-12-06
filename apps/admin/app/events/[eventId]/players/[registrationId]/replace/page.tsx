import { redirect } from "next/navigation"

import type { EventGroup } from "@repo/domain/types"

import { DetailPage } from "@/components/list"
import { apiGet } from "@/lib/server-api"

import { groupParams } from "../components/group-params"
import { ReplaceForm } from "../components/replace-form"

/** Put another player, not registered for the event, in a slot of the group. */
export default async function ReplacePlayerPage({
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
			title="Replace a player"
			description="The slot's fees stay with it. Any difference in greens fee is shown, not charged. The new player is emailed."
			backHref={groupHref}
			backLabel="Group"
		>
			<ReplaceForm eventId={eventId} registrationId={registrationId} players={players} />
		</DetailPage>
	)
}
