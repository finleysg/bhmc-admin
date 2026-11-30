import { notFound } from "next/navigation"

import type { ClubEvent } from "@repo/domain/types"

import { DetailPage } from "@/components/list"
import { apiGet } from "@/lib/server-api"

import { EventDocumentForm } from "../components/event-document-form"

export default async function NewEventDocumentPage({
	params,
}: {
	params: Promise<{ eventId: string }>
}) {
	const eventId = Number((await params).eventId)
	if (!Number.isInteger(eventId)) notFound()
	const event = await apiGet<ClubEvent>(`/events/${eventId}`)

	return (
		<DetailPage
			title="Add document"
			backHref={`/events/${eventId}/documents`}
			backLabel="Documents"
		>
			<EventDocumentForm eventId={eventId} season={event.season} />
		</DetailPage>
	)
}
