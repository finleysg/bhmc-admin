import Link from "next/link"
import { notFound } from "next/navigation"

import { getAmount, isTeamFee, parseLocalDate } from "@repo/domain/functions"
import {
	RegistrationTypeChoices,
	type AvailableSlotGroup,
	type ClubEvent,
	type EventFeeWithType,
	type Player,
} from "@repo/domain/types"

import { DetailPage } from "@/components/list"
import { Badge } from "@/components/shadcn/badge"
import { Button } from "@/components/shadcn/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/shadcn/card"
import type { SearchParams } from "@/lib/list-params"
import { apiGet, apiRequest } from "@/lib/server-api"

import { startOf } from "../components/start"

import { AddPlayersForm, type FeeChoice, type OpenStart } from "./components/add-players-form"
import { PlayerAdder } from "./components/player-adder"

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)

/**
 * Add players to the event as a new group. The players (and, where players choose a start, the
 * course) are kept in the URL; the start, fees, and payment are chosen in the form.
 */
export default async function AddPlayersPage({
	params,
	searchParams,
}: {
	params: Promise<{ eventId: string }>
	searchParams: Promise<SearchParams>
}) {
	const eventId = Number((await params).eventId)
	if (!Number.isInteger(eventId)) notFound()
	const query = await searchParams
	const base = `/events/${eventId}/players`
	const ids = [
		...new Set(
			(first(query.players) ?? "")
				.split(",")
				.map(Number)
				.filter((n) => Number.isInteger(n) && n > 0),
		),
	]

	const [event, found] = await Promise.all([
		apiGet<ClubEvent>(`/events/${eventId}/setup`),
		Promise.all(ids.map((id) => apiRequest<Player>(`/registration/players/${id}`))),
	])
	const players = found.flatMap((r) => (r.ok ? [r.data] : []))
	const href = (playerIds: number[], course?: number) => {
		const search = new URLSearchParams()
		if (playerIds.length) search.set("players", playerIds.join(","))
		if (course) search.set("course", String(course))
		const qs = search.toString()
		return `${base}/new${qs ? `?${qs}` : ""}`
	}
	const membersOnly = event.registrationType === RegistrationTypeChoices.MEMBER

	const courses = event.courses ?? []
	const asked = Number(first(query.course))
	const course = event.canChoose ? (courses.find((c) => c.id === asked) ?? courses[0]) : undefined
	let starts: OpenStart[] = []
	if (course && players.length > 0) {
		const spots = await apiGet<AvailableSlotGroup[]>(
			`/events/${eventId}/open-spots?courseId=${course.id}&players=${players.length}`,
		)
		starts = spots.map((s) => ({
			value: `${s.holeId}:${s.startingOrder}`,
			label:
				startOf(
					event,
					s,
					s.slots.flatMap((slot) => (slot.hole ? [slot.hole] : [])),
				) ?? `Hole ${s.holeNumber}, group ${s.startingOrder + 1}`,
			open: s.slots.length,
		}))
	}

	const date = parseLocalDate(event.startDate)
	const fees = (event.eventFees ?? []).slice().sort((a, b) => a.displayOrder - b.displayOrder)
	const feeChoices: FeeChoice[] = fees.map((fee) => ({
		id: fee.id,
		name: fee.feeType?.name ?? `Fee ${fee.id}`,
		isRequired: fee.isRequired,
		teamSize: isTeamFee(event, fee.feeType?.name ?? "") ? event.teamSize : 1,
		amounts: Object.fromEntries(
			players.map((p) => [p.id, getAmount(fee as EventFeeWithType, p, date)]),
		),
	}))

	return (
		<DetailPage
			title="Add players"
			description="The players are added as a new group, signed up by you and registered to the first player with an account. Each player is emailed; when you request payment, that player's email has the payment link."
			backHref={base}
			backLabel="Players"
		>
			<Card>
				<CardHeader>
					<CardTitle>Players</CardTitle>
				</CardHeader>
				<CardContent className="space-y-4">
					{players.length === 0 ? (
						<p className="text-sm text-muted-foreground">No players yet.</p>
					) : (
						<ul className="divide-y">
							{players.map((p) => (
								<li key={p.id} className="flex items-center justify-between gap-2 py-2">
									<span className="flex flex-wrap items-center gap-2">
										{p.firstName} {p.lastName}
										{membersOnly && !p.isMember && <Badge variant="outline">Not a member</Badge>}
									</span>
									<Button asChild variant="ghost" size="sm">
										<Link
											href={href(
												players.filter((x) => x.id !== p.id).map((x) => x.id),
												course?.id,
											)}
										>
											Remove
										</Link>
									</Button>
								</li>
							))}
						</ul>
					)}
					<PlayerAdder playerIds={players.map((p) => p.id)} courseId={course?.id} base={base} />
				</CardContent>
			</Card>

			{players.length > 0 && event.canChoose && courses.length > 1 && (
				<div className="flex flex-wrap gap-2">
					{courses.map((c) => (
						<Button
							key={c.id}
							asChild
							size="sm"
							variant={c.id === course?.id ? "default" : "outline"}
						>
							<Link
								href={href(
									players.map((p) => p.id),
									c.id,
								)}
							>
								{c.name}
							</Link>
						</Button>
					))}
				</div>
			)}

			{players.length > 0 && (
				<AddPlayersForm
					key={`${players.map((p) => p.id).join(",")}-${course?.id ?? ""}`}
					eventId={eventId}
					canChoose={event.canChoose}
					courseName={course?.name ?? null}
					starts={starts}
					players={players.map((p) => ({ id: p.id, name: `${p.firstName} ${p.lastName}` }))}
					fees={feeChoices}
				/>
			)}
		</DetailPage>
	)
}
