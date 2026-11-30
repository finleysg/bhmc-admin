import { int, longtext, mysqlTable, primaryKey, varchar } from "drizzle-orm/mysql-core"

/** Titled markdown blocks on public pages, found by key (Django content.PageContent). */
export const pageContent = mysqlTable(
	"content_pagecontent",
	{
		id: int().autoincrement().notNull(),
		key: varchar({ length: 20 }).notNull(),
		title: varchar({ length: 120 }),
		content: longtext().notNull(),
	},
	(table) => [primaryKey({ columns: [table.id], name: "content_pagecontent_id" })],
)

/** Photo and document tags (Django content.Tag). */
export const contentTag = mysqlTable(
	"content_tag",
	{
		id: int().autoincrement().notNull(),
		name: varchar({ length: 40 }).notNull(),
	},
	(table) => [primaryKey({ columns: [table.id], name: "content_tag_id" })],
)
