import {
	type AnyMySqlColumn,
	date,
	datetime,
	index,
	int,
	json,
	mediumtext,
	mysqlTable,
	primaryKey,
	tinyint,
	unique,
	varchar,
} from "drizzle-orm/mysql-core"

import { authGroup, authUser } from "./auth.schema"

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

/** Reminders about an event's credit or cash payouts, put off until a date (core.PayoutSnooze). */
export const payoutSnooze = mysqlTable(
	"core_payoutsnooze",
	{
		id: int().autoincrement().notNull(),
		eventId: int("event_id")
			.notNull()
			.references(() => event.id),
		payoutType: varchar("payout_type", { length: 10 }).notNull(),
		remindOn: date("remind_on", { mode: "string" }).notNull(),
		snoozedById: int("snoozed_by_id")
			.notNull()
			.references(() => authUser.id),
		snoozedAt: datetime("snoozed_at", { mode: "string", fsp: 6 }).notNull(),
	},
	(table) => [
		primaryKey({ columns: [table.id], name: "core_payoutsnooze_id" }),
		unique("payout_snooze_unique").on(table.eventId, table.payoutType),
	],
)

/** An alert email an admin has opted in to (Django model core.AlertSubscription). */
export const alertSubscription = mysqlTable(
	"core_alertsubscription",
	{
		id: int().autoincrement().notNull(),
		userId: int("user_id")
			.notNull()
			.references(() => authUser.id),
		alert: varchar({ length: 40 }).notNull(),
		subscribedAt: datetime("subscribed_at", { mode: "string", fsp: 6 }).notNull(),
	},
	(table) => [
		primaryKey({ columns: [table.id], name: "core_alertsubscription_id" }),
		unique("alert_subscription_unique").on(table.userId, table.alert),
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

/*
 * Document Library (Django models core.Library*, ADR 0007). The API holds the rules: visibility,
 * unique names outside Trash, and the 4-level depth limit. FULLTEXT indexes
 * (library_file_name_ft, library_file_text_ft) and the generated live-name columns with their
 * unique indexes (library_file_live_name, library_folder_live_name) exist in the database but
 * not here.
 */

/** A folder; a null parent is a top-level folder. */
export const libraryFolder = mysqlTable(
	"core_libraryfolder",
	{
		id: int().autoincrement().notNull(),
		name: varchar({ length: 200 }).notNull(),
		parentId: int("parent_id").references((): AnyMySqlColumn => libraryFolder.id),
		restricted: tinyint().notNull(),
		createdById: int("created_by_id")
			.notNull()
			.references(() => authUser.id),
		createdAt: datetime("created_at", { mode: "string", fsp: 6 }).notNull(),
		deletedAt: datetime("deleted_at", { mode: "string", fsp: 6 }),
		deletedById: int("deleted_by_id").references(() => authUser.id),
		deletedBatchId: varchar("deleted_batch_id", { length: 36 }),
	},
	(table) => [
		primaryKey({ columns: [table.id], name: "core_libraryfolder_id" }),
		index("core_libraryfolder_deleted_batch_id_d18dfa18").on(table.deletedBatchId),
	],
)

/** Admin roles (Django groups) whose board members may see a restricted folder. */
export const libraryFolderRole = mysqlTable(
	"core_libraryfolderrole",
	{
		id: int().autoincrement().notNull(),
		folderId: int("folder_id")
			.notNull()
			.references(() => libraryFolder.id),
		groupId: int("group_id")
			.notNull()
			.references(() => authGroup.id),
	},
	(table) => [
		primaryKey({ columns: [table.id], name: "core_libraryfolderrole_id" }),
		unique("library_folder_role_unique").on(table.folderId, table.groupId),
	],
)

/** A file; a null folder is the library root. */
export const libraryFile = mysqlTable(
	"core_libraryfile",
	{
		id: int().autoincrement().notNull(),
		folderId: int("folder_id").references(() => libraryFolder.id),
		name: varchar({ length: 255 }).notNull(),
		currentVersionId: int("current_version_id").references(
			(): AnyMySqlColumn => libraryFileVersion.id,
		),
		createdById: int("created_by_id")
			.notNull()
			.references(() => authUser.id),
		createdAt: datetime("created_at", { mode: "string", fsp: 6 }).notNull(),
		updatedById: int("updated_by_id")
			.notNull()
			.references(() => authUser.id),
		updatedAt: datetime("updated_at", { mode: "string", fsp: 6 }).notNull(),
		deletedAt: datetime("deleted_at", { mode: "string", fsp: 6 }),
		deletedById: int("deleted_by_id").references(() => authUser.id),
		deletedBatchId: varchar("deleted_batch_id", { length: 36 }),
	},
	(table) => [
		primaryKey({ columns: [table.id], name: "core_libraryfile_id" }),
		index("core_libraryfile_deleted_batch_id_214ecd04").on(table.deletedBatchId),
	],
)

/** One uploaded version of a file. */
export const libraryFileVersion = mysqlTable(
	"core_libraryfileversion",
	{
		id: int().autoincrement().notNull(),
		fileId: int("file_id")
			.notNull()
			.references((): AnyMySqlColumn => libraryFile.id),
		version: int({ unsigned: true }).notNull(),
		storageKey: varchar("storage_key", { length: 100 }).notNull(),
		originalFilename: varchar("original_filename", { length: 255 }).notNull(),
		contentType: varchar("content_type", { length: 100 }).notNull(),
		size: int({ unsigned: true }).notNull(),
		sha256: varchar({ length: 64 }).notNull(),
		uploadedById: int("uploaded_by_id")
			.notNull()
			.references(() => authUser.id),
		uploadedAt: datetime("uploaded_at", { mode: "string", fsp: 6 }).notNull(),
		restoredFromVersionId: int("restored_from_version_id").references(
			(): AnyMySqlColumn => libraryFileVersion.id,
		),
	},
	(table) => [
		primaryKey({ columns: [table.id], name: "core_libraryfileversion_id" }),
		unique("library_file_version_unique").on(table.fileId, table.version),
		index("core_libraryfileversion_storage_key_f2d1751d").on(table.storageKey),
	],
)

/** Text extracted from a version, for full-text search. */
export const libraryFileText = mysqlTable(
	"core_libraryfiletext",
	{
		id: int().autoincrement().notNull(),
		versionId: int("version_id")
			.notNull()
			.references(() => libraryFileVersion.id),
		body: mediumtext().notNull(),
	},
	(table) => [
		primaryKey({ columns: [table.id], name: "core_libraryfiletext_id" }),
		unique("version_id").on(table.versionId),
	],
)

/** A free-form tag; `name` has a case-insensitive collation. */
export const libraryTag = mysqlTable(
	"core_librarytag",
	{
		id: int().autoincrement().notNull(),
		name: varchar({ length: 60 }).notNull(),
		createdById: int("created_by_id")
			.notNull()
			.references(() => authUser.id),
		createdAt: datetime("created_at", { mode: "string", fsp: 6 }).notNull(),
	},
	(table) => [
		primaryKey({ columns: [table.id], name: "core_librarytag_id" }),
		unique("name").on(table.name),
	],
)

export const libraryFileTag = mysqlTable(
	"core_libraryfiletag",
	{
		id: int().autoincrement().notNull(),
		fileId: int("file_id")
			.notNull()
			.references(() => libraryFile.id),
		tagId: int("tag_id")
			.notNull()
			.references(() => libraryTag.id),
	},
	(table) => [
		primaryKey({ columns: [table.id], name: "core_libraryfiletag_id" }),
		unique("library_file_tag_unique").on(table.fileId, table.tagId),
	],
)

/**
 * A library file published to the public site (ADR 0007, amended). The bucket stays private:
 * the API's public route redirects to a short-lived signed link to the current version.
 */
export const libraryPublication = mysqlTable(
	"core_librarypublication",
	{
		id: int().autoincrement().notNull(),
		fileId: int("file_id")
			.notNull()
			.references(() => libraryFile.id),
		eventId: int("event_id").references(() => event.id),
		/** The public document types: T tee times, L flights, R results, ... */
		documentType: varchar("document_type", { length: 1 }).notNull(),
		title: varchar({ length: 120 }).notNull(),
		publishedById: int("published_by_id")
			.notNull()
			.references(() => authUser.id),
		publishedAt: datetime("published_at", { mode: "string", fsp: 6 }).notNull(),
	},
	(table) => [
		primaryKey({ columns: [table.id], name: "core_librarypublication_id" }),
		unique("core_librarypublication_file_id_key").on(table.fileId),
	],
)
