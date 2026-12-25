import { datetime, int, mysqlTable, primaryKey, varchar } from "drizzle-orm/mysql-core"

import { document } from "./announcements.schema"
import { contentTag } from "./content.schema"

/** Photos (Django documents.Photo). `raw_image` is the media key, e.g. photos/2026/x.jpg. */
export const photo = mysqlTable(
	"documents_photo",
	{
		id: int().autoincrement().notNull(),
		year: int().notNull(),
		caption: varchar({ length: 240 }),
		rawImage: varchar("raw_image", { length: 100 }).notNull(),
		createdBy: varchar("created_by", { length: 100 }).notNull(),
		lastUpdate: datetime("last_update", { mode: "string", fsp: 6 }).notNull(),
		playerId: int("player_id"),
	},
	(table) => [primaryKey({ columns: [table.id], name: "documents_photo_id" })],
)

export const photoTag = mysqlTable(
	"documents_phototag",
	{
		id: int().autoincrement().notNull(),
		photoId: int("document_id")
			.notNull()
			.references(() => photo.id),
		tagId: int("tag_id")
			.notNull()
			.references(() => contentTag.id),
	},
	(table) => [primaryKey({ columns: [table.id], name: "documents_phototag_id" })],
)

/** The fixed slots for club documents (Django documents.ClubDocumentCode). */
export const clubDocumentCode = mysqlTable(
	"documents_clubdocumentcode",
	{
		id: int().autoincrement().notNull(),
		code: varchar({ length: 6 }).notNull().unique("code"),
		displayName: varchar("display_name", { length: 100 }).notNull(),
		location: varchar({ length: 50 }).notNull(),
	},
	(table) => [primaryKey({ columns: [table.id], name: "documents_clubdocumentcode_id" })],
)

/** The document currently filling a club document code (Django documents.StaticDocument). */
export const staticDocument = mysqlTable(
	"documents_staticdocument",
	{
		id: int().autoincrement().notNull(),
		code: varchar({ length: 6 }).notNull().unique("code"),
		documentId: int("document_id")
			.notNull()
			.references(() => document.id),
	},
	(table) => [primaryKey({ columns: [table.id], name: "documents_staticdocument_id" })],
)

export const documentTag = mysqlTable(
	"documents_documenttag",
	{
		id: int().autoincrement().notNull(),
		documentId: int("document_id")
			.notNull()
			.references(() => document.id),
		tagId: int("tag_id")
			.notNull()
			.references(() => contentTag.id),
	},
	(table) => [primaryKey({ columns: [table.id], name: "documents_documenttag_id" })],
)
