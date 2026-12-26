import Link from "next/link"
import { ArrowLeft, Home } from "lucide-react"

import { fetchApi } from "@/lib/fetchers"
import { resolveEventFromParams } from "@/lib/event-utils"
import type { RegistrationSlot } from "@/lib/types"
import { loadReserveTables } from "@/lib/registration/reserve-utils"
import { RegistrationStatus } from "@/lib/registration/types"
import { RegisteredGrid } from "./registered-grid"
import { RegisteredList } from "./registered-list"

interface EventRegistration {
	id: number
	signed_up_by: string
	created_date: string
	slots: RegistrationSlot[]
}

export interface Reservation {
	registrationId: number
	slotId: number
	playerId: number
	name: string
	sortName: string
	signedUpBy: string
	signupDate: string
	sessionName: string | null
}

function convertRegistrationsToReservations(
	registrations: EventRegistration[],
	sessionMap: Map<number, string>,
): Reservation[] {
	const reservations: Reservation[] = []
	for (const reg of registrations) {
		for (const slot of reg.slots) {
			if (slot.status === RegistrationStatus.Reserved && slot.player) {
				reservations.push({
					registrationId: reg.id,
					slotId: slot.id,
					playerId: slot.player.id,
					name: `${slot.player.first_name} ${slot.player.last_name}`,
					sortName: `${slot.player.last_name}, ${slot.player.first_name}`,
					signedUpBy: reg.signed_up_by,
					signupDate: reg.created_date,
					sessionName: slot.session ? (sessionMap.get(slot.session) ?? null) : null,
				})
			}
		}
	}
	return reservations
}

interface RegistrationsPageProps {
	params: Promise<{ eventDate: string; eventName: string }>
}

export default async function RegistrationsPage({ params }: RegistrationsPageProps) {
	const { eventDate, eventName } = await params
	const event = await resolveEventFromParams(eventDate, eventName)

	const eventDetailUrl = `/event/${eventDate}/${eventName}`

	const sessions = event.sessions ?? []
	const sessionMap = new Map(sessions.map((s) => [s.id, s.name]))
	const hasSessions = sessions.length > 0

	let content: React.ReactNode
	if (event.can_choose) {
		const slots = await fetchApi<RegistrationSlot[]>(
			`/public/registration-slots?event_id=${event.id}`,
			{ revalidate: 0 },
		)
		const tables = loadReserveTables(event, slots)
		content = <RegisteredGrid tables={tables} />
	} else {
		const registrations = await fetchApi<EventRegistration[]>(
			`/public/registrations?event_id=${event.id}`,
			{ revalidate: 0 },
		)
		const reservations = convertRegistrationsToReservations(registrations, sessionMap)
		content = (
			<RegisteredList
				reservations={reservations}
				eventName={event.name}
				hasSessions={hasSessions}
			/>
		)
	}

	return (
		<>
			<div className="mb-4 flex gap-4">
				<Link
					href={eventDetailUrl}
					className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
				>
					<ArrowLeft className="size-4" />
					Event Details
				</Link>
				<Link
					href="/"
					className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
				>
					<Home className="size-4" />
					Home
				</Link>
			</div>
			{content}
		</>
	)
}
