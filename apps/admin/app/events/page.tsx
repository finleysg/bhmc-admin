import Link from "next/link"

import { getEventTypeName, parseLocalDate } from "@repo/domain/functions"
import {
	EventTypeChoices,
	RegistrationTypeChoices,
	type ClubEvent,
	type ReadinessSummary,
} from "@repo/domain/types"

import { Button } from "@/components/shadcn/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/shadcn/card"
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/shadcn/table"
import { apiGet, apiRequest } from "@/lib/server-api"

import { AllEventsToggle } from "./components/all-events-toggle"
import { ReadinessDot } from "./components/readiness-indicator"
import { ScrollToUpcoming } from "./components/scroll-to-upcoming"
import { SeasonSelect } from "./components/season-select"

const eventTypeColor: Record<string, string> = {
	[EventTypeChoices.WEEKNIGHT]: "text-success",
	[EventTypeChoices.WEEKEND_MAJOR]: "text-info",
	[EventTypeChoices.OPEN]: "text-secondary",
	[EventTypeChoices.OTHER]: "text-error",
}

function formatDate(dateString: string) {
	return parseLocalDate(dateString).toLocaleDateString("en-US", {
		weekday: "short",
		month: "short",
		day: "numeric",
	})
}

export default async function EventsPage({
	searchParams,
}: {
	searchParams: Promise<{ season?: string; all?: string }>
}) {
	const params = await searchParams
	const requested = Number(params.season)
	const showAll = params.all === "1"
	const season = Number.isInteger(requested) && requested > 0 ? requested : new Date().getFullYear()

	const [allEvents, readiness] = await Promise.all([
		apiGet<ClubEvent[]>(`/events?season=${season}`),
		// Event Admin only: other admins see the list without readiness.
		apiRequest<ReadinessSummary[]>(`/readiness?season=${season}`),
	])
	const readinessOf = new Map(
		(readiness.ok ? readiness.data : []).filter((r) => r.applies).map((r) => [r.eventId, r]),
	)
	const events = allEvents
		.filter((e) => showAll || e.registrationType !== RegistrationTypeChoices.NONE)
		.sort((a, b) => a.startDate.localeCompare(b.startDate))
	const today = new Date().toISOString().slice(0, 10)
	const upcomingId = events.find((e) => e.startDate >= today)?.id

	return (
		<div className="mx-auto max-w-3xl space-y-4 md:py-8">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<h2 className="font-heading text-2xl font-bold">Events</h2>
				<div className="flex flex-wrap gap-2">
					<Button asChild variant="outline">
						<Link href={`/events/roll-forward?season=${season}`}>Roll forward</Link>
					</Button>
					<Button asChild variant="outline">
						<Link href={`/events/fee-change?season=${season}`}>Change a fee</Link>
					</Button>
					<Button asChild variant="outline">
						<Link href="/events/fee-types">Fee types</Link>
					</Button>
					<Button asChild variant="outline">
						<Link href="/events/courses">Courses</Link>
					</Button>
					<Button asChild>
						<Link href={`/events/new?season=${season}`}>New event</Link>
					</Button>
				</div>
			</div>
			<Card>
				<CardHeader className="flex flex-row items-center justify-between">
					<CardTitle>{season} season</CardTitle>
					<div className="flex items-center gap-4">
						<AllEventsToggle all={showAll} />
						<SeasonSelect season={season} />
					</div>
				</CardHeader>
				<CardContent>
					{events.length === 0 ? (
						<p className="py-8 text-center text-muted-foreground">No events found</p>
					) : (
						<ScrollToUpcoming className="max-h-[70vh] overflow-y-auto">
							<Table>
								<TableHeader>
									<TableRow>
										<TableHead>Date</TableHead>
										<TableHead>Event</TableHead>
										<TableHead>Type</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{events.map((event) => (
										<TableRow
											key={event.id}
											data-upcoming={event.id === upcomingId ? "" : undefined}
											className="relative cursor-pointer"
										>
											<TableCell className="whitespace-nowrap">
												{formatDate(event.startDate)}
											</TableCell>
											<TableCell>
												<span className="flex items-center gap-2">
													<Link
														href={`/events/${event.id}`}
														// Stretched link: its click area covers the whole row.
														className="after:absolute after:inset-0"
													>
														{event.name}
													</Link>
													{readinessOf.has(event.id) && (
														<ReadinessDot counts={readinessOf.get(event.id)!} />
													)}
												</span>
											</TableCell>
											<TableCell
												className={`whitespace-nowrap font-medium ${eventTypeColor[event.eventType] ?? ""}`}
											>
												{getEventTypeName(event.eventType)}
											</TableCell>
										</TableRow>
									))}
								</TableBody>
							</Table>
						</ScrollToUpcoming>
					)}
				</CardContent>
			</Card>
		</div>
	)
}
