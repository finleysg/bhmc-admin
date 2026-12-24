import Link from "next/link"
import { notFound } from "next/navigation"

import { formatCurrency } from "@repo/domain/functions"
import type { EventDirectPayments } from "@repo/domain/types"

import { Badge } from "@/components/shadcn/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/shadcn/card"
import { formatClubDateTime } from "@/lib/club-time"
import { apiGet } from "@/lib/server-api"

import { DirectPaymentForm } from "./components/direct-payment-form"
import { VoidButton } from "./components/void-button"

/** Money paid directly for the event, outside registration, for unusual situations (Event Admin). */
export default async function DirectPaymentsPage({
	params,
}: {
	params: Promise<{ eventId: string }>
}) {
	const eventId = Number((await params).eventId)
	if (!Number.isInteger(eventId)) notFound()
	const direct = await apiGet<EventDirectPayments>(`/events/${eventId}/direct-payments`)

	return (
		<div className="mx-auto max-w-3xl space-y-4 md:py-8">
			<Card>
				<CardHeader>
					<CardTitle>Record a direct payment</CardTitle>
					<p className="text-sm text-muted-foreground">
						For money paid outside the site in an unusual situation: cash, a check, or a Venmo to
						someone&apos;s own account. This documents it for the finance report; it doesn&apos;t
						mark anyone&apos;s fee paid. To do that, use{" "}
						<Link href={`/check-in/${eventId}`} className="text-primary hover:underline">
							check-in
						</Link>{" "}
						for cash at the tee, or add the fee in the{" "}
						<Link href={`/events/${eventId}/inspector`} className="text-primary hover:underline">
							Registration Inspector
						</Link>
						, instead of this form, so the money isn&apos;t counted twice.
					</p>
				</CardHeader>
				<CardContent>
					{/* A new entry gives a fresh form. */}
					<DirectPaymentForm key={direct.entries[0]?.id ?? 0} eventId={eventId} />
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle>Recorded: {formatCurrency(direct.total)}</CardTitle>
				</CardHeader>
				<CardContent>
					{direct.entries.length === 0 ? (
						<p className="text-sm text-muted-foreground">
							Nothing recorded here. Cash taken at check-in is in the finance report.
						</p>
					) : (
						<ul className="divide-y">
							{direct.entries.map((e) => (
								<li key={e.id} className="flex items-start justify-between gap-4 py-3">
									<div className="space-y-1">
										<p className="flex flex-wrap items-center gap-2 font-medium">
											<span className={e.voided ? "line-through" : ""}>
												{formatCurrency(e.amount)} ({e.method}) from {e.paidBy}
											</span>
											{e.voided && <Badge variant="outline">Voided</Badge>}
										</p>
										<p className="text-sm">{e.note}</p>
										<p className="text-xs text-muted-foreground">
											Recorded by {e.recordedBy}, {formatClubDateTime(e.recordedAt)}
										</p>
										{e.voided && (
											<p className="text-xs text-muted-foreground">
												Voided by {e.voided.by}, {formatClubDateTime(e.voided.at)}:{" "}
												{e.voided.reason}
											</p>
										)}
									</div>
									{!e.voided && <VoidButton eventId={eventId} entry={e} />}
								</li>
							))}
						</ul>
					)}
				</CardContent>
			</Card>
		</div>
	)
}
