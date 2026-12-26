import { drizzle } from "drizzle-orm/mysql2"
import { readMigrationFiles } from "drizzle-orm/migrator"
import { migrate } from "drizzle-orm/mysql2/migrator"
import * as mysql from "mysql2/promise"
import * as path from "path"

const MIGRATIONS_FOLDER = path.resolve(__dirname, "..", "..", "drizzle")

/** The last Django migration, which the baseline migration (0000) includes. */
const LAST_DJANGO_MIGRATION = "0028_alert_subscription"

/** Applies the migrations in `apps/api/drizzle` that the database doesn't have yet. */
export async function migrateDatabase(url: string): Promise<void> {
	const conn = await mysql.createConnection({ uri: url })
	try {
		await adoptDjangoDatabase(conn)
		await migrate(drizzle(conn), { migrationsFolder: MIGRATIONS_FOLDER })
	} finally {
		await conn.end()
	}
}

/**
 * A database that Django's migrations built already has the baseline's tables, so record the
 * baseline as applied instead of running it. Does nothing once a migration has been recorded.
 */
async function adoptDjangoDatabase(conn: mysql.Connection): Promise<void> {
	if (await hasRows(conn, "__drizzle_migrations")) return
	if (!(await hasRows(conn, "django_migrations"))) return

	const [last] = await conn.query<mysql.RowDataPacket[]>(
		"SELECT 1 FROM django_migrations WHERE app = 'core' AND name = ?",
		[LAST_DJANGO_MIGRATION],
	)
	if (last.length === 0) {
		throw new Error(`Run Django's migrations first: core.${LAST_DJANGO_MIGRATION} is missing`)
	}

	const baseline = readMigrationFiles({ migrationsFolder: MIGRATIONS_FOLDER })[0]
	// The same table the migrator creates.
	await conn.query(
		"CREATE TABLE IF NOT EXISTS `__drizzle_migrations` (id SERIAL PRIMARY KEY, hash TEXT NOT NULL, created_at BIGINT)",
	)
	await conn.query("INSERT INTO `__drizzle_migrations` (hash, created_at) VALUES (?, ?)", [
		baseline.hash,
		baseline.folderMillis,
	])
}

async function hasRows(conn: mysql.Connection, table: string): Promise<boolean> {
	const [tables] = await conn.query<mysql.RowDataPacket[]>("SHOW TABLES LIKE ?", [table])
	if (tables.length === 0) return false
	const [rows] = await conn.query<mysql.RowDataPacket[]>(`SELECT 1 FROM \`${table}\` LIMIT 1`)
	return rows.length > 0
}

// Reads no .env file: a checkout's may point at production, so the caller must name the database.
if (require.main === module) {
	const url = process.env.DATABASE_URL
	if (!url) {
		console.error("Set DATABASE_URL to the database to migrate")
		process.exit(1)
	}
	migrateDatabase(url).then(
		() => console.log(`Database migrations are up to date on ${new URL(url).host}`),
		(error) => {
			console.error("Database migration failed", error)
			process.exit(1)
		},
	)
}
