import { notFound } from "next/navigation"

import { parseLocalDate } from "@repo/domain/functions"
import type { ClubEvent, EventPreparation, EventReadiness } from "@repo/domain/types"

import { apiGet, apiRequest } from "@/lib/server-api"

import { countFindings, ReadinessIndicator } from "../components/readiness-indicator"

export default async function EventLayout({
	children,
	params,
}: {
	children: React.ReactNode
	params: Promise<{ eventId: string }>
}) {
	const eventId = Number((await params).eventId)
	if (!Number.isInteger(eventId)) notFound()

	// The setup read works for events that are not complete yet (no fees or courses).
	const [event, readiness] = await Promise.all([
		apiGet<ClubEvent>(`/events/${eventId}/setup`),
		// Event Admin only: other admins see the event without the indicator.
		apiRequest<EventReadiness>(`/events/${eventId}/readiness`),
	])
	// Once registration opens, the milestone is Ready to Play (without reading Golf Genius here).
	const play =
		readiness.ok && !readiness.data.applies
			? await apiRequest<EventPreparation>(`/events/${eventId}/preparation`)
			: null
	const date = parseLocalDate(event.startDate).toLocaleDateString("en-US", {
		month: "short",
		day: "numeric",
		year: "numeric",
	})

	return (
		<div>
			<div className="flex justify-center pt-4 md:px-8 md:pt-8">
				<div className="w-full max-w-3xl px-4 md:px-0">
					<h2 className="mb-4 text-center text-xl font-bold text-primary">
						{date}: {event.name}
					</h2>
					{readiness.ok && readiness.data.applies && (
						<div className="mb-4 flex justify-center">
							<ReadinessIndicator eventId={eventId} counts={countFindings(readiness.data)} />
						</div>
					)}
					{play?.ok && play.data.applies && (
						<div className="mb-4 flex justify-center">
							<ReadinessIndicator
								eventId={eventId}
								counts={countFindings(play.data.readiness)}
								milestone="play"
							/>
						</div>
					)}
				</div>
			</div>
			{children}
		</div>
	)
}
