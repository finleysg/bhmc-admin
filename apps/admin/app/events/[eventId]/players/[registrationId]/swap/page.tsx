import { redirect } from "next/navigation"

import type { EventGroup, EventPlayerRow, Page } from "@repo/domain/types"

import { DetailPage } from "@/components/list"
import { Button } from "@/components/shadcn/button"
import { Card, CardContent } from "@/components/shadcn/card"
import { Field, FieldLabel } from "@/components/shadcn/field"
import { Input } from "@/components/shadcn/input"
import type { SearchParams } from "@/lib/list-params"
import { apiGet } from "@/lib/server-api"

import { groupParams } from "../components/group-params"
import { SwapForm } from "../components/swap-form"

/** Swap a player of the group with a player of another group; their fees go with them. */
export default async function SwapPlayersPage({
	params,
	searchParams,
}: {
	params: Promise<{ eventId: string; registrationId: string }>
	searchParams: Promise<SearchParams>
}) {
	const { eventId, registrationId } = groupParams(await params)
	const groupHref = `/events/${eventId}/players/${registrationId}`
	const raw = (await searchParams).q
	const q = (Array.isArray(raw) ? raw[0] : raw)?.trim() ?? ""
	const [group, found] = await Promise.all([
		apiGet<EventGroup>(`/events/${eventId}/groups/${registrationId}`),
		q
			? apiGet<Page<EventPlayerRow>>(
					`/events/${eventId}/players?${new URLSearchParams({ q, pageSize: "25" })}`,
				)
			: null,
	])
	const players = group.slots.filter((s) => s.playerId !== null)
	if (players.length === 0) redirect(groupHref)
	const others = (found?.items ?? []).filter((p) => p.registrationId !== registrationId)

	return (
		<DetailPage
			title="Swap players"
			description="The two players trade places; their fees go with them. Both are emailed their new start."
			backHref={groupHref}
			backLabel="Group"
		>
			<Card>
				<CardContent>
					<form method="get" className="flex items-end gap-2">
						<Field className="flex-1">
							<FieldLabel htmlFor="swap-search">Find the player to swap with</FieldLabel>
							<Input
								id="swap-search"
								name="q"
								defaultValue={q}
								placeholder="Name, GHIN, or email"
							/>
						</Field>
						<Button type="submit" variant="outline">
							Search
						</Button>
					</form>
				</CardContent>
			</Card>
			{q && (
				<SwapForm
					key={q}
					eventId={eventId}
					registrationId={registrationId}
					players={players}
					others={others}
				/>
			)}
		</DetailPage>
	)
}
