import type { Announcement, AnnouncementDocument, AnnouncementVisibility } from "@repo/domain/types"

import { fromMysqlDatetime } from "../common"
import type { AnnouncementRow } from "../database"

import type { AnnouncementDocumentRow, AnnouncementEvent } from "./announcements.repository"

export function toAnnouncement(
	row: AnnouncementRow,
	event: AnnouncementEvent | null,
	documents: AnnouncementDocumentRow[],
): Announcement {
	return {
		id: row.id,
		title: row.title,
		text: row.text,
		visibility: row.visibility as AnnouncementVisibility,
		starts: fromMysqlDatetime(row.starts),
		expires: fromMysqlDatetime(row.expires),
		event,
		documents: documents.map((d): AnnouncementDocument => ({
			id: d.id,
			title: d.title,
			documentType: d.documentType,
			year: d.year,
		})),
	}
}
