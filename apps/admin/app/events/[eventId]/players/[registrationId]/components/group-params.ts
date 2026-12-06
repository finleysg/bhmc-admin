import { notFound } from "next/navigation"

/** The event and group ids from a group page's route, or the not-found page. */
export function groupParams(params: { eventId: string; registrationId: string }) {
	const eventId = Number(params.eventId)
	const registrationId = Number(params.registrationId)
	if (!Number.isInteger(eventId) || !Number.isInteger(registrationId)) notFound()
	return { eventId, registrationId }
}
