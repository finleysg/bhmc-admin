import Link from "next/link"

import type { ClubEvent, EventGroup } from "@repo/domain/types"

import { DetailItem, DetailList } from "@/components/detail-list"
import { DetailPage } from "@/components/list"
import { Badge } from "@/components/shadcn/badge"
import { Button } from "@/components/shadcn/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/shadcn/card"
import { formatClubDateTime } from "@/lib/club-time"
import { returnPath, type SearchParams } from "@/lib/list-params"
import { apiGet } from "@/lib/server-api"

import { money, startLabel } from "../components/format"

import { groupParams } from "./components/group-params"
import { NotesForm } from "./components/notes-form"

/** One group of the event: its players and fees, its notes, and the changes that can be made. */
export default async function GroupPage({
	params,
	searchParams,
}: {
	params: Promise<{ eventId: string; registrationId: string }>
	searchParams: Promise<SearchParams>
}) {
	const { eventId, registrationId } = groupParams(await params)
	const base = `/events/${eventId}/players`
	const back = returnPath((await searchParams).returnTo, base)
	const [group, event] = await Promise.all([
		apiGet<EventGroup>(`/events/${eventId}/groups/${registrationId}`),
		apiGet<ClubEvent>(`/events/${eventId}/setup`),
	])
	const here = `${base}/${registrationId}`
	const players = group.slots.filter((s) => s.playerId !== null)

	return (
		<DetailPage
			title={players.map((s) => s.playerName).join(", ") || `Group ${group.id}`}
			description={startLabel(group.courseName, group.start)}
			backHref={back}
			backLabel="Players"
			actions={
				players.length > 0 && (
					<div className="flex flex-wrap gap-2">
						<Button asChild variant="outline" size="sm">
							<Link href={`${here}/drop`}>Drop</Link>
						</Button>
						{event.canChoose && (
							<Button asChild variant="outline" size="sm">
								<Link href={`${here}/move`}>Move</Link>
							</Button>
						)}
						<Button asChild variant="outline" size="sm">
							<Link href={`${here}/replace`}>Replace</Link>
						</Button>
						<Button asChild variant="outline" size="sm">
							<Link href={`${here}/swap`}>Swap</Link>
						</Button>
					</div>
				)
			}
		>
			<Card>
				<CardHeader>
					<CardTitle>Players and fees</CardTitle>
				</CardHeader>
				<CardContent>
					{players.length === 0 ? (
						<p className="text-sm text-muted-foreground">No players are left in this group.</p>
					) : (
						<ul className="divide-y">
							{players.map((slot) => (
								<li key={slot.id} className="space-y-2 py-3 first:pt-0 last:pb-0">
									<div className="font-medium">{slot.playerName}</div>
									{slot.fees.length === 0 ? (
										<p className="text-sm text-muted-foreground">No fees</p>
									) : (
										<ul className="flex flex-wrap gap-2">
											{slot.fees.map((fee) => (
												<li key={fee.id}>
													<Badge variant={fee.isPaid ? "secondary" : "outline"}>
														{fee.feeTypeName} {money(fee.amount)}
														{fee.isPaid ? "" : fee.isWaived ? " (waived)" : " (unpaid)"}
													</Badge>
												</li>
											))}
										</ul>
									)}
								</li>
							))}
						</ul>
					)}
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle>Group</CardTitle>
				</CardHeader>
				<CardContent className="space-y-4">
					<DetailList className="grid-cols-1 sm:grid-cols-3">
						<DetailItem label="Signed up by" value={group.signedUpBy} />
						<DetailItem label="Signed up" value={formatClubDateTime(group.createdDate)} />
						<DetailItem
							label="Payments and history"
							value={
								<Link
									href={`/events/${eventId}/inspector/${group.id}`}
									className="text-primary hover:underline"
								>
									Registration Inspector
								</Link>
							}
						/>
					</DetailList>
					<NotesForm eventId={eventId} registrationId={group.id} notes={group.notes} />
				</CardContent>
			</Card>
		</DetailPage>
	)
}
