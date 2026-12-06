import Link from "next/link"
import { redirect } from "next/navigation"

import { getStart, type SlotStart } from "@repo/domain/functions"
import type { AvailableSlotGroup, ClubEvent, EventGroup, Hole } from "@repo/domain/types"

import { DetailPage } from "@/components/list"
import { Button } from "@/components/shadcn/button"
import type { SearchParams } from "@/lib/list-params"
import { apiGet } from "@/lib/server-api"

import { groupParams } from "../components/group-params"
import { MoveForm, type OpenStart } from "../components/move-form"

/** A start's label, e.g. "8:10 AM" or "8B"; null when the event's setup can't say. */
function startOf(event: ClubEvent, slot: SlotStart, holes: Hole[]): string | null {
	try {
		const start = getStart(event, slot, holes)
		return start === "N/A" ? null : start
	} catch {
		return null
	}
}

/** Move players of the group to another start with room for them (events where players choose). */
export default async function MovePlayersPage({
	params,
	searchParams,
}: {
	params: Promise<{ eventId: string; registrationId: string }>
	searchParams: Promise<SearchParams>
}) {
	const { eventId, registrationId } = groupParams(await params)
	const groupHref = `/events/${eventId}/players/${registrationId}`
	const [group, event] = await Promise.all([
		apiGet<EventGroup>(`/events/${eventId}/groups/${registrationId}`),
		apiGet<ClubEvent>(`/events/${eventId}/setup`),
	])
	const players = group.slots.filter((s) => s.playerId !== null)
	const courses = event.courses ?? []
	if (!event.canChoose || players.length === 0 || courses.length === 0) redirect(groupHref)

	const asked = Number((await searchParams).course)
	const course =
		courses.find((c) => c.id === asked) ??
		courses.find((c) => c.id === group.courseId) ??
		courses[0]
	const spots = await apiGet<AvailableSlotGroup[]>(
		`/events/${eventId}/open-spots?courseId=${course.id}&players=1`,
	)
	const starts: OpenStart[] = spots.map((s) => {
		const holes = s.slots.flatMap((slot) => (slot.hole ? [slot.hole] : []))
		return {
			value: `${s.holeId}:${s.startingOrder}`,
			label: startOf(event, s, holes) ?? `Hole ${s.holeNumber}, group ${s.startingOrder + 1}`,
			open: s.slots.length,
		}
	})

	return (
		<DetailPage
			title="Move players"
			description={`Now at ${[group.courseName, group.start].filter(Boolean).join(" ") || "no start"}. Their fees go with them; moving to another course puts them in a new group there. The players are emailed.`}
			backHref={groupHref}
			backLabel="Group"
		>
			{courses.length > 1 && (
				<div className="flex flex-wrap gap-2">
					{courses.map((c) => (
						<Button
							key={c.id}
							asChild
							size="sm"
							variant={c.id === course.id ? "default" : "outline"}
						>
							<Link href={`${groupHref}/move?course=${c.id}`}>{c.name}</Link>
						</Button>
					))}
				</div>
			)}
			<MoveForm
				key={course.id}
				eventId={eventId}
				registrationId={registrationId}
				players={players}
				courseName={course.name}
				starts={starts}
			/>
		</DetailPage>
	)
}
