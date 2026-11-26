import {
	datetime,
	index,
	int,
	json,
	mysqlTable,
	primaryKey,
	tinyint,
	unique,
	varchar,
} from "drizzle-orm/mysql-core"

import { authUser } from "./auth.schema"

import { event } from "./events.schema"
import { player } from "./registration.schema"

export const lowScore = mysqlTable(
	"core_lowscore",
	{
		id: int("id").autoincrement().notNull(),
		season: int("season").notNull(),
		courseName: varchar("course_name", { length: 40 }).notNull(),
		score: int("score").notNull(),
		playerId: int("player_id")
			.notNull()
			.references(() => player.id),
		isNet: tinyint("is_net").notNull(),
	},
	(table) => [primaryKey({ columns: [table.id] })],
)

export const champion = mysqlTable(
	"core_majorchampion",
	{
		id: int("id").autoincrement().notNull(),
		season: int("season").notNull(),
		eventName: varchar("event_name", { length: 60 }).notNull(),
		flight: varchar("flight", { length: 30 }).notNull(),
		score: int("score").notNull(),
		playerId: int("player_id")
			.notNull()
			.references(() => player.id),
		isNet: tinyint("is_net").notNull(),
		eventId: int("event_id").references(() => event.id),
		teamId: varchar("team_id", { length: 8 }),
	},
	(table) => [primaryKey({ columns: [table.id] })],
)

/** One administrative change (Django model core.AdminAuditEntry). Insert-only. */
export const adminAuditEntry = mysqlTable(
	"core_adminauditentry",
	{
		id: int().autoincrement().notNull(),
		createdAt: datetime("created_at", { mode: "string", fsp: 6 }).notNull(),
		actorId: int("actor_id")
			.notNull()
			.references(() => authUser.id),
		client: varchar({ length: 3 }).notNull(),
		operation: varchar({ length: 60 }).notNull(),
		entityType: varchar("entity_type", { length: 30 }).notNull(),
		entityId: int("entity_id").notNull(),
		eventId: int("event_id").references(() => event.id),
		changes: json().notNull(),
	},
	(table) => [
		primaryKey({ columns: [table.id], name: "core_adminauditentry_id" }),
		index("audit_entity_idx").on(table.entityType, table.entityId),
		index("audit_created_idx").on(table.createdAt),
	],
)

/** An operational setting (Django model core.AdminSetting). Keys and defaults live in src/settings. */
export const adminSetting = mysqlTable(
	"core_adminsetting",
	{
		id: int().autoincrement().notNull(),
		key: varchar({ length: 60 }).notNull(),
		value: json().notNull(),
		updatedById: int("updated_by_id")
			.notNull()
			.references(() => authUser.id),
		updatedAt: datetime("updated_at", { mode: "string", fsp: 6 }).notNull(),
	},
	(table) => [
		primaryKey({ columns: [table.id], name: "core_adminsetting_id" }),
		unique("key").on(table.key),
	],
)

/** A readiness warning accepted for one event (Django model core.ReadinessDismissal). */
export const readinessDismissal = mysqlTable(
	"core_readinessdismissal",
	{
		id: int().autoincrement().notNull(),
		eventId: int("event_id")
			.notNull()
			.references(() => event.id),
		code: varchar({ length: 40 }).notNull(),
		subject: varchar({ length: 60 }).notNull(),
		dismissedById: int("dismissed_by_id")
			.notNull()
			.references(() => authUser.id),
		dismissedAt: datetime("dismissed_at", { mode: "string", fsp: 6 }).notNull(),
	},
	(table) => [
		primaryKey({ columns: [table.id], name: "core_readinessdismissal_id" }),
		unique("readiness_dismissal_unique").on(table.eventId, table.code, table.subject),
	],
)

/**
 * An OAuth client registered with the API's authorization server (Django model
 * core.OAuthClient). `clientId` is the public OAuth client_id; other tables reference `id`.
 */
export const oauthClient = mysqlTable(
	"core_oauthclient",
	{
		id: int().autoincrement().notNull(),
		clientId: varchar("client_id", { length: 64 }).notNull(),
		clientName: varchar("client_name", { length: 200 }).notNull(),
		redirectUris: json("redirect_uris").$type<string[]>().notNull(),
		createdAt: datetime("created_at", { mode: "string", fsp: 6 }).notNull(),
	},
	(table) => [
		primaryKey({ columns: [table.id], name: "core_oauthclient_id" }),
		unique("client_id").on(table.clientId),
	],
)

/** A single-use authorization code, stored hashed (Django model core.OAuthAuthorizationCode). */
export const oauthAuthorizationCode = mysqlTable(
	"core_oauthauthorizationcode",
	{
		id: int().autoincrement().notNull(),
		codeHash: varchar("code_hash", { length: 64 }).notNull(),
		clientPk: int("client_id")
			.notNull()
			.references(() => oauthClient.id),
		userId: int("user_id")
			.notNull()
			.references(() => authUser.id),
		codeChallenge: varchar("code_challenge", { length: 128 }).notNull(),
		redirectUri: varchar("redirect_uri", { length: 500 }).notNull(),
		resource: varchar({ length: 500 }).notNull(),
		expiresAt: datetime("expires_at", { mode: "string", fsp: 6 }).notNull(),
		usedAt: datetime("used_at", { mode: "string", fsp: 6 }),
	},
	(table) => [
		primaryKey({ columns: [table.id], name: "core_oauthauthorizationcode_id" }),
		unique("code_hash").on(table.codeHash),
	],
)

/** An access/refresh token pair, stored hashed (Django model core.OAuthToken). */
export const oauthToken = mysqlTable(
	"core_oauthtoken",
	{
		id: int().autoincrement().notNull(),
		accessTokenHash: varchar("access_token_hash", { length: 64 }).notNull(),
		refreshTokenHash: varchar("refresh_token_hash", { length: 64 }).notNull(),
		clientPk: int("client_id")
			.notNull()
			.references(() => oauthClient.id),
		userId: int("user_id")
			.notNull()
			.references(() => authUser.id),
		familyId: varchar("family_id", { length: 36 }).notNull(),
		resource: varchar({ length: 500 }).notNull(),
		accessExpiresAt: datetime("access_expires_at", { mode: "string", fsp: 6 }).notNull(),
		refreshExpiresAt: datetime("refresh_expires_at", { mode: "string", fsp: 6 }).notNull(),
		createdAt: datetime("created_at", { mode: "string", fsp: 6 }).notNull(),
		lastUsedAt: datetime("last_used_at", { mode: "string", fsp: 6 }),
		revokedAt: datetime("revoked_at", { mode: "string", fsp: 6 }),
	},
	(table) => [
		primaryKey({ columns: [table.id], name: "core_oauthtoken_id" }),
		unique("access_token_hash").on(table.accessTokenHash),
		unique("refresh_token_hash").on(table.refreshTokenHash),
		index("core_oauthtoken_family_id").on(table.familyId),
	],
)
