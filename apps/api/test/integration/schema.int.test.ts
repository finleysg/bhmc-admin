import { sql } from "drizzle-orm"
import { getTableConfig, MySqlTable } from "drizzle-orm/mysql-core"

import * as schema from "../../src/database/schema"

import { closeTestDb, testDb } from "./support/db"

/** Unique keys on generated columns, which the Drizzle schema leaves out (see core.schema.ts). */
const NOT_IN_SCHEMA = ["library_file_live_name", "library_folder_live_name"]

const tables = Object.values(schema as Record<string, unknown>)
	.filter((value): value is MySqlTable => value instanceof MySqlTable)
	.map((table) => getTableConfig(table))

afterAll(closeTestDb)

// Migrations are generated from the Drizzle schema, so a key that it has wrong ends up in a
// migration that fails, or never gets one.
it("describes the same keys as the database", async () => {
	const [rows] = (await testDb().execute(sql`
		SELECT table_name AS tableName, index_name AS name, non_unique AS nonUnique,
			GROUP_CONCAT(column_name ORDER BY seq_in_index) AS columns_
		FROM information_schema.statistics
		WHERE table_schema = DATABASE() AND index_name <> 'PRIMARY'
		GROUP BY table_name, index_name, non_unique
	`)) as unknown as [{ tableName: string; name: string; nonUnique: number; columns_: string }[]]
	const inDatabase = (unique: boolean) =>
		rows
			.filter((row) => (row.nonUnique === 0) === unique && !NOT_IN_SCHEMA.includes(row.name))
			.filter((row) => tables.some((table) => table.name === row.tableName))
			.map((row) => `${row.tableName}.${row.name}(${row.columns_})`)

	const uniques = tables.flatMap((table) =>
		table.uniqueConstraints.map(
			(key) => `${table.name}.${key.name}(${key.columns.map((c) => c.name).join()})`,
		),
	)
	const columnUniques = tables.flatMap((table) =>
		table.columns
			.filter((column) => column.isUnique)
			.map((column) => `${table.name}.${column.uniqueName}(${column.name})`),
	)
	const indexes = tables.flatMap((table) =>
		table.indexes.map(
			({ config }) =>
				`${table.name}.${config.name}(${config.columns.map((c) => ("name" in c ? c.name : "?")).join()})`,
		),
	)

	expect([...uniques, ...columnUniques].sort()).toEqual(inDatabase(true).sort())
	// The database also has an index for each foreign key, and full-text indexes.
	expect(inDatabase(false)).toEqual(expect.arrayContaining(indexes))
})
