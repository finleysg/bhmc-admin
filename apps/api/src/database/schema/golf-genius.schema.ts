import {
	datetime,
	int,
	json,
	longtext,
	mysqlTable,
	primaryKey,
	tinyint,
	unique,
	varchar,
} from "drizzle-orm/mysql-core"

import { event } from "./events.schema"

export const integrationLog = mysqlTable(
	"core_golfgeniusintegrationlog",
	{
		id: int().autoincrement().notNull(),
		actionName: varchar("action_name", { length: 20 }).notNull(),
		actionDate: datetime("action_date", { mode: "date", fsp: 6 }).notNull(),
		details: longtext(),
		eventId: int("event_id")
			.notNull()
			.references(() => event.id)
			.notNull(),
		isSuccessful: tinyint("is_successful").notNull(),
		runId: varchar("run_id", { length: 36 }),
		status: varchar({ length: 10 }).notNull(),
		progress: json(),
		finishedAt: datetime("finished_at", { mode: "date", fsp: 6 }),
	},
	(table) => [
		primaryKey({ columns: [table.id], name: "core_golfgeniusintegrationlog_id" }),
		unique("run_id").on(table.runId),
	],
)
