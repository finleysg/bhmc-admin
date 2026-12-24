import Link from "next/link"

import { parseLocalDate } from "@repo/domain/functions"
import type { CheckInEvent } from "@repo/domain/types"

import { Card, CardContent } from "@/components/shadcn/card"
import { apiGet } from "@/lib/server-api"

/** The events around today, for a starter to open (Starter or Event Admin). */
export default async function CheckInPage() {
	const events = await apiGet<CheckInEvent[]>("/check-in")

	return (
		<div className="mx-auto max-w-3xl space-y-4 md:py-8">
			<h2 className="font-heading text-2xl font-bold">Check-in</h2>
			{events.length === 0 && <p className="text-muted-foreground">No events in the next week.</p>}
			{events.map((e) => (
				<Link key={e.eventId} href={`/check-in/${e.eventId}`} className="block">
					<Card className="py-4 transition-colors hover:bg-muted/50">
						<CardContent className="px-4">
							<p className="text-lg font-semibold text-primary">{e.eventName}</p>
							<p className="text-sm text-muted-foreground">
								{parseLocalDate(e.startDate).toLocaleDateString("en-US", {
									weekday: "long",
									month: "long",
									day: "numeric",
								})}
							</p>
						</CardContent>
					</Card>
				</Link>
			))}
		</div>
	)
}
