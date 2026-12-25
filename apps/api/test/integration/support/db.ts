import { drizzle, MySql2Database } from "drizzle-orm/mysql2"
import * as mysql from "mysql2/promise"

import { dbNameOf } from "./urls"

let pool: mysql.Pool | undefined
let db: MySql2Database | undefined

/** Direct connection to the test database, for seeding and assertions. */
export function testDb(): MySql2Database {
	if (!db) {
		pool = mysql.createPool({ uri: process.env.DATABASE_URL, connectionLimit: 2 })
		db = drizzle(pool)
	}
	return db
}

/**
 * A separate connection, for tests that play a second admin: open a
 * transaction, lock rows, change them, and commit while the app waits.
 * The caller must `end()` it.
 */
export function openConnection(): Promise<mysql.Connection> {
	return mysql.createConnection({ uri: process.env.DATABASE_URL })
}

export async function closeTestDb(): Promise<void> {
	await pool?.end()
	pool = undefined
	db = undefined
}

/**
 * Tables the tests write to, children first. Add a table here when a test
 * (or the code it exercises) starts writing to it.
 */
const RESET_TABLES = [
	"register_registrationchangelog",
	"register_registrationfee",
	"payments_refund",
	"payments_directpayment",
	"payments_payment",
	"register_registrationslot",
	"register_registration",
	"core_ace",
	"core_boardmember",
	"damcup_damcup",
	"policies_policy",
	"register_player",
	"documents_phototag",
	"documents_documenttag",
	"documents_photo",
	"documents_staticdocument",
	"documents_clubdocumentcode",
	"messaging_announcement_documents",
	"messaging_announcement",
	"documents_document",
	"core_readinessdismissal",
	"core_payoutsnooze",
	"core_alertsubscription",
	"core_golfgeniusintegrationlog",
	"events_eventpairing",
	"core_lowscore",
	"core_majorchampion",
	"events_tournamentresult",
	"events_tournament",
	"events_round",
	"events_eventsessionfee",
	"events_eventsession",
	"events_eventfee",
	"events_feetype",
	"events_event_courses",
	"events_event",
	"content_tag",
	"content_pagecontent",
	"messaging_contactmessage",
	"courses_tee",
	"courses_hole",
	"courses_course",
	"core_librarypublication",
	"core_libraryfiletag",
	"core_librarytag",
	"core_libraryfiletext",
	"core_libraryfileversion",
	"core_libraryfile",
	"core_libraryfolderrole",
	"core_libraryfolder",
	"core_adminauditentry",
	"core_adminsetting",
	"core_oauthtoken",
	"core_oauthauthorizationcode",
	"core_oauthclient",
	"authtoken_token",
	"auth_user_groups",
	"auth_user",
]

/**
 * Empties every table the tests write to. Call in beforeEach. It deletes rather than
 * truncates: TRUNCATE rebuilds each table, which was most of the suite's run time.
 */
export async function resetDb(): Promise<void> {
	testDb()
	// FOREIGN_KEY_CHECKS is per connection, so hold one for the whole reset.
	const conn = await pool!.getConnection()
	try {
		await conn.query("SET FOREIGN_KEY_CHECKS = 0")
		await conn.beginTransaction()
		for (const table of RESET_TABLES) {
			await conn.query(`DELETE FROM \`${table}\``)
		}
		await conn.commit()
	} finally {
		await conn.query("SET FOREIGN_KEY_CHECKS = 1")
		conn.release()
	}
}

/**
 * Recreates a Jest worker's database as a copy of the template: every table's schema, and the
 * rows Django's migrations put in tables the tests don't write to (such as the role groups).
 * Fresh tables also restart ids at 1, so they never climb into the made-up ids that tests use
 * for missing rows.
 */
export async function createWorkerDb(templateUrl: string, workerUrl: string): Promise<void> {
	const template = dbNameOf(templateUrl)
	const worker = dbNameOf(workerUrl)
	const conn = await mysql.createConnection({ uri: templateUrl })
	try {
		await conn.query(`DROP DATABASE IF EXISTS \`${worker}\``)
		await conn.query(`CREATE DATABASE \`${worker}\` CHARACTER SET utf8mb4`)
		const [tables] = await conn.query<mysql.RowDataPacket[]>("SHOW TABLES")
		const names = tables.map((row) => Object.values(row)[0] as string)
		if (names.length === 0) {
			throw new Error(`"${template}" has no tables. Run pnpm --filter api test:integration:setup`)
		}
		const schemas: string[] = []
		for (const name of names) {
			const [rows] = await conn.query<mysql.RowDataPacket[]>(`SHOW CREATE TABLE \`${name}\``)
			// Drop the template's id counter, so the copy starts at 1.
			schemas.push((rows[0]["Create Table"] as string).replace(/ AUTO_INCREMENT=\d+/, ""))
		}
		await conn.query(`USE \`${worker}\``)
		await conn.query("SET FOREIGN_KEY_CHECKS = 0")
		for (const schema of schemas) await conn.query(schema)
		for (const name of names.filter((n) => !RESET_TABLES.includes(n))) {
			await conn.query(`INSERT INTO \`${name}\` SELECT * FROM \`${template}\`.\`${name}\``)
		}
	} finally {
		await conn.end()
	}
}
