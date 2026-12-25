import {
	date,
	decimal,
	int,
	longtext,
	mysqlTable,
	primaryKey,
	varchar,
} from "drizzle-orm/mysql-core"

import { player } from "./registration.schema"

/** Holes in one (Django core.Ace). */
export const ace = mysqlTable(
	"core_ace",
	{
		id: int().autoincrement().notNull(),
		season: int().notNull(),
		holeName: varchar("hole_name", { length: 30 }).notNull(),
		playerId: int("player_id")
			.notNull()
			.references(() => player.id),
		shotDate: date("shot_date", { mode: "string" }),
	},
	(table) => [primaryKey({ columns: [table.id], name: "core_ace_id" })],
)

/** Board members (Django core.BoardMember). */
export const boardMember = mysqlTable(
	"core_boardmember",
	{
		id: int().autoincrement().notNull(),
		role: varchar({ length: 40 }).notNull(),
		termExpires: int("term_expires").notNull(),
		playerId: int("player_id")
			.notNull()
			.references(() => player.id),
	},
	(table) => [primaryKey({ columns: [table.id], name: "core_boardmember_id" })],
)

/** One season's Dam Cup result (Django damcup.DamCup). */
export const damCup = mysqlTable(
	"damcup_damcup",
	{
		id: int().autoincrement().notNull(),
		season: int().notNull().unique("unique_season"),
		goodGuys: decimal("good_guys", { precision: 3, scale: 1 }).notNull(),
		badGuys: decimal("bad_guys", { precision: 3, scale: 1 }).notNull(),
		site: varchar({ length: 30 }).notNull(),
	},
	(table) => [primaryKey({ columns: [table.id], name: "damcup_damcup_id" })],
)

/** Policies, local rules, and FAQs on the public policies page (Django policies.Policy). */
export const policy = mysqlTable(
	"policies_policy",
	{
		id: int().autoincrement().notNull(),
		policyType: varchar("policy_type", { length: 1 }).notNull(),
		title: varchar({ length: 120 }).notNull(),
		description: longtext().notNull(),
	},
	(table) => [primaryKey({ columns: [table.id], name: "policies_policy_id" })],
)
