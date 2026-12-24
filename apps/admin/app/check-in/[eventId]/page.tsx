import Link from "next/link"
import { notFound } from "next/navigation"

import { parseLocalDate } from "@repo/domain/functions"
import type { EventCheckIn } from "@repo/domain/types"

import { Button } from "@/components/shadcn/button"
import { apiGet } from "@/lib/server-api"

import { CheckInBoard } from "./components/check-in-board"

const day = (date: string) =>
	parseLocalDate(date).toLocaleDateString("en-US", {
		weekday: "short",
		month: "short",
		day: "numeric",
	})

/** An event's groups in tee order: who owes a fee, and recording the cash they pay. */
export default async function EventCheckInPage({
	params,
	searchParams,
}: {
	params: Promise<{ eventId: string }>
	searchParams: Promise<{ round?: string }>
}) {
	const eventId = Number((await params).eventId)
	if (!Number.isInteger(eventId)) notFound()
	const round = Number((await searchParams).round)
	const event = await apiGet<EventCheckIn>(
		`/check-in/${eventId}${Number.isInteger(round) && round > 0 ? `?round=${round}` : ""}`,
	)

	return (
		<div className="mx-auto max-w-3xl space-y-4 md:py-8">
			<h2 className="text-center text-xl font-bold text-primary">
				{day(event.startDate)}: {event.eventName}
			</h2>
			{event.rounds.length > 1 && (
				<div className="flex justify-center gap-2">
					{event.rounds.map((r) => (
						<Button
							key={r.id}
							asChild
							size="sm"
							variant={r.id === event.roundId ? "default" : "outline"}
						>
							<Link href={`/check-in/${eventId}?round=${r.id}`}>{day(r.roundDate)}</Link>
						</Button>
					))}
				</div>
			)}
			{event.roundId === null && (
				<p className="text-center text-sm text-muted-foreground">
					The tee sheet hasn&apos;t been imported yet, so players are shown as they signed up.
				</p>
			)}
			<CheckInBoard eventId={eventId} groups={event.groups} />
		</div>
	)
}
