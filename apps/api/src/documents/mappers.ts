import type {
	ClubDocumentCode,
	Document,
	DocumentTypeCode,
	StaticDocument,
} from "@repo/domain/types"

import { fromMysqlDatetime } from "../common"
import type { ClubDocumentCodeRow, StaticDocumentRow } from "../database"

import type { DocumentWithEvent } from "./documents.repository"

/** `url` turns a stored media key into its public URL. */
export function toDocument(row: DocumentWithEvent, url: (key: string) => string): Document {
	const d = row.document
	return {
		id: d.id,
		year: d.year ?? 0,
		title: d.title,
		documentType: d.documentType as DocumentTypeCode,
		file: d.file ? url(d.file) : "",
		event: d.eventId,
		eventType: row.eventType,
		createdBy: d.createdBy,
		lastUpdate: fromMysqlDatetime(d.lastUpdate),
	}
}

export function toClubDocumentCode(row: ClubDocumentCodeRow): ClubDocumentCode {
	return { id: row.id, code: row.code, displayName: row.displayName, location: row.location }
}

export function toStaticDocument(row: StaticDocumentRow, document: Document): StaticDocument {
	return { id: row.id, code: row.code, document }
}
