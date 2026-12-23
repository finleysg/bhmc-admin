import { formatCurrency, parseLocalDate } from "@repo/domain/functions"
import type { EventPayoutTotals, PayoutTotal } from "@repo/domain/types"

import { DataTable } from "@/components/list"
import { apiGet } from "@/lib/server-api"

import { SeasonSelect } from "../events/components/season-select"

import { PayoutStatus } from "./components/payout-status"

const Total = ({ payout }: { payout: PayoutTotal | null }) =>
	payout ? (
		<span className="inline-flex flex-wrap items-center gap-2">
			{formatCurrency(payout.total)}
			<PayoutStatus status={payout.status} />
		</span>
	) : (
		<span className="text-muted-foreground">None</span>
	)

/** The season's events with payouts, and where each stands (Payouts or Event Admin). */
export default async function PayoutsPage({
	searchParams,
}: {
	searchParams: Promise<{ season?: string }>
}) {
	const requested = Number((await searchParams).season)
	const season = Number.isInteger(requested) && requested > 0 ? requested : new Date().getFullYear()
	const events = await apiGet<EventPayoutTotals[]>(`/payouts?season=${season}`)

	return (
		<div className="mx-auto max-w-3xl space-y-4 md:py-8">
			<div className="flex flex-wrap items-start justify-between gap-2">
				<div className="space-y-1">
					<h2 className="font-heading text-2xl font-bold">Event Payouts</h2>
					<p className="text-sm text-muted-foreground">
						Confirmed payouts are ready: post the credit in the pro shop&apos;s system, or deliver
						the cash to the pro shop, then mark them here.
					</p>
				</div>
				<SeasonSelect season={season} />
			</div>
			{events.length === 0 ? (
				<p className="text-sm text-muted-foreground">No payouts in {season}.</p>
			) : (
				<DataTable
					rows={events}
					rowKey={(e) => e.eventId}
					rowHref={(e) => `/payouts/${e.eventId}`}
					columns={[
						{ header: "Event", cell: (e) => e.eventName },
						{
							header: "Date",
							cell: (e) =>
								parseLocalDate(e.startDate).toLocaleDateString("en-US", {
									month: "short",
									day: "numeric",
								}),
						},
						{ header: "Pro shop credit", cell: (e) => <Total payout={e.credit} /> },
						{ header: "Cash (skins)", cell: (e) => <Total payout={e.cash} /> },
					]}
				/>
			)}
		</div>
	)
}
