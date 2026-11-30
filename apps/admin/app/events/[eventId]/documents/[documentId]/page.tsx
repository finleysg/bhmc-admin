import { notFound } from "next/navigation"

import { DOCUMENT_TYPES, type Document } from "@repo/domain/types"

import { DetailItem, DetailList } from "@/components/detail-list"
import { documentFileName } from "@/lib/documents"
import { DeleteButton, DetailPage } from "@/components/list"
import { returnPath, type SearchParams } from "@/lib/list-params"
import { apiGet } from "@/lib/server-api"

import { deleteEventDocument } from "../actions"
import { EventDocumentForm } from "../components/event-document-form"

export default async function EventDocumentPage({
	params,
	searchParams,
}: {
	params: Promise<{ eventId: string; documentId: string }>
	searchParams: Promise<SearchParams>
}) {
	const { eventId: eventParam, documentId: documentParam } = await params
	const eventId = Number(eventParam)
	const documentId = Number(documentParam)
	if (!Number.isInteger(eventId) || !Number.isInteger(documentId)) notFound()
	const base = `/events/${eventId}/documents`
	const back = returnPath((await searchParams).returnTo, base)
	const doc = await apiGet<Document>(`/documents/${documentId}`)
	if (doc.event !== eventId) notFound()

	return (
		<DetailPage
			title={doc.title}
			description={DOCUMENT_TYPES[doc.documentType] ?? doc.documentType}
			backHref={back}
			backLabel="Documents"
			actions={
				<DeleteButton
					title={`Delete ${doc.title}?`}
					description="The document is removed from the event and the public site."
					action={deleteEventDocument.bind(null, eventId, documentId, back)}
				/>
			}
		>
			<DetailList>
				<DetailItem
					label="File"
					value={
						<a
							href={doc.file}
							target="_blank"
							rel="noopener noreferrer"
							className="text-primary hover:underline"
						>
							{documentFileName(doc)}
						</a>
					}
				/>
				<DetailItem label="Uploaded by" value={doc.createdBy} />
			</DetailList>
			<EventDocumentForm eventId={eventId} season={doc.year} document={doc} />
		</DetailPage>
	)
}
