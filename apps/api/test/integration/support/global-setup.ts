import { createWorkerDb } from "./db"
import { TEMPLATE_URL, workerUrl } from "./urls"

/** Runs once, before any test file: gives each Jest worker its own fresh database. */
export default async function globalSetup({ maxWorkers }: { maxWorkers: number }): Promise<void> {
	const workers = Array.from({ length: maxWorkers }, (_, i) => i + 1)
	await Promise.all(workers.map((id) => createWorkerDb(TEMPLATE_URL, workerUrl(id))))
}
