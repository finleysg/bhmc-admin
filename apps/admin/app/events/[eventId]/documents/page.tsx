import { notFound } from "next/navigation"

import type { ClubEvent, Document } from "@repo/domain/types"

import { apiGet } from "@/lib/server-api"

import { EventDocumentList } from "./components/event-document-list"

/** The event's documents: tee times, flights, results, and the like. */
export default async function EventDocumentsPage({
	params,
}: {
	params: Promise<{ eventId: string }>
}) {
	const eventId = Number((await params).eventId)
	if (!Number.isInteger(eventId)) notFound()

	const [event, documents] = await Promise.all([
		apiGet<ClubEvent>(`/events/${eventId}`),
		apiGet<Document[]>(`/documents?eventId=${eventId}`),
	])

	return (
		<div className="mx-auto max-w-3xl space-y-6 md:py-8">
			<h3 className="font-heading text-2xl font-bold">Documents</h3>
			<EventDocumentList eventId={eventId} season={event.season} documents={documents} />
		</div>
	)
}
