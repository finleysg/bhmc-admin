import { ChevronRightIcon } from "lucide-react"
import { notFound } from "next/navigation"

import { formatCurrency, parseLocalDate } from "@repo/domain/functions"
import type { EventPayouts } from "@repo/domain/types"

import { MoneyWarnings } from "@/components/money-warnings"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/shadcn/card"
import { formatClubDateTime } from "@/lib/club-time"
import { apiGet } from "@/lib/server-api"

import { PayoutStatus } from "../components/payout-status"

import { ReverseButton, SettleButton, SnoozeButton } from "./components/payout-actions"

const TITLE = { Credit: "Pro shop credit", Cash: "Cash (skins)" }

/** An event's credit and cash payouts, and marking them posted or delivered. */
export default async function EventPayoutsPage({
	params,
}: {
	params: Promise<{ eventId: string }>
}) {
	const eventId = Number((await params).eventId)
	if (!Number.isInteger(eventId)) notFound()
	const event = await apiGet<EventPayouts>(`/events/${eventId}/payouts`)

	return (
		<div className="mx-auto max-w-3xl space-y-4 md:py-8">
			<h2 className="text-center text-xl font-bold text-primary">
				{parseLocalDate(event.startDate).toLocaleDateString("en-US", {
					month: "short",
					day: "numeric",
					year: "numeric",
				})}
				: {event.eventName}
			</h2>
			<MoneyWarnings warnings={event.warnings} />
			{event.groups.length === 0 && (
				<p className="text-center text-muted-foreground">This event has no payouts.</p>
			)}
			{event.groups.map((group) => (
				<Card key={group.method}>
					<CardHeader>
						<CardTitle className="flex flex-wrap items-center gap-2">
							{TITLE[group.method]}: {formatCurrency(group.total)}
							<PayoutStatus status={group.status} />
						</CardTitle>
						{group.settled && (
							<p className="text-sm text-muted-foreground">
								Last marked by {group.settled.by}, {formatClubDateTime(group.settled.at)}
							</p>
						)}
						{group.remindOn && (
							<p className="text-sm text-muted-foreground">
								Reminder emails are off until{" "}
								{parseLocalDate(group.remindOn).toLocaleDateString("en-US", {
									month: "short",
									day: "numeric",
								})}
								.
							</p>
						)}
						{group.status === "Pending" && (
							<p className="text-sm text-muted-foreground">
								The results aren&apos;t final. An Event Admin closes the event first.
							</p>
						)}
						<div className="flex flex-wrap gap-2">
							{group.status === "Confirmed" && (
								<>
									<SettleButton eventId={eventId} group={group} />
									<SnoozeButton eventId={eventId} method={group.method} />
								</>
							)}
							{group.players.some((p) => p.status === "Posted" || p.status === "Delivered") && (
								<ReverseButton eventId={eventId} method={group.method} />
							)}
						</div>
					</CardHeader>
					<CardContent>
						<details className="group text-sm">
							<summary className="flex cursor-pointer items-center gap-2 py-1">
								<ChevronRightIcon className="size-4 shrink-0 transition-transform group-open:rotate-90" />
								{group.players.length} player{group.players.length === 1 ? "" : "s"}
							</summary>
							<ul className="divide-y">
								{group.players.map((p) => (
									<li key={p.playerId} className="flex items-center gap-3 py-2">
										<span className="flex-1">{p.playerName}</span>
										<span className="tabular-nums">{formatCurrency(p.amount)}</span>
										<span className="w-24 text-right">
											<PayoutStatus status={p.status} />
										</span>
									</li>
								))}
							</ul>
						</details>
					</CardContent>
				</Card>
			))}
		</div>
	)
}
