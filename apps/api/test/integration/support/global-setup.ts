import { migrateDatabase } from "../../../src/database/migrate"

import { createWorkerDb } from "./db"
import { TEMPLATE_URL, workerUrl } from "./urls"

/**
 * Runs once, before any test file: applies new migrations to the template, then gives each Jest
 * worker its own fresh copy.
 */
export default async function globalSetup({ maxWorkers }: { maxWorkers: number }): Promise<void> {
	await migrateDatabase(TEMPLATE_URL)
	const workers = Array.from({ length: maxWorkers }, (_, i) => i + 1)
	await Promise.all(workers.map((id) => createWorkerDb(TEMPLATE_URL, workerUrl(id))))
}
