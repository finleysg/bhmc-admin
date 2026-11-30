"use client"

import type { ClubDocumentSlot } from "@repo/domain/types"

import { DocumentForm } from "@/components/forms/document-form"

import { setClubDocument } from "../actions"

/** Uploads a new document and points the club document code at it. */
export function ClubDocumentUpload({ slot }: { slot: ClubDocumentSlot }) {
	return (
		<DocumentForm
			defaults={{
				title: slot.document?.title ?? slot.displayName,
				documentType: slot.document?.documentType ?? "O",
				year: new Date().getFullYear(),
				eventId: null,
			}}
			submitLabel={slot.document ? "Replace" : "Upload"}
			afterSave={(doc) => setClubDocument(slot.code, doc.id, slot.staticDocumentId)}
		/>
	)
}
