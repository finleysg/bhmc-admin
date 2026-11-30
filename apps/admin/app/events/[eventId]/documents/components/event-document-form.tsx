"use client"

import type { Document } from "@repo/domain/types"

import { DocumentForm } from "@/components/forms/document-form"
import { documentFileName } from "@/lib/documents"

interface EventDocumentFormProps {
	eventId: number
	season: number
	/** Edit this document; without it the form uploads a new one. */
	document?: Document
}

/** Uploads an event document, or edits one (optionally replacing its file). */
export function EventDocumentForm({ eventId, season, document }: EventDocumentFormProps) {
	return (
		<DocumentForm
			defaults={{
				title: document?.title ?? "",
				documentType: document?.documentType ?? "O",
				year: document?.year ?? season,
				eventId,
			}}
			documentId={document?.id}
			currentFile={document ? documentFileName(document) : undefined}
			submitLabel={document ? "Save" : "Upload"}
			savedHref={document ? undefined : (doc) => `/events/${eventId}/documents/${doc.id}`}
		/>
	)
}
