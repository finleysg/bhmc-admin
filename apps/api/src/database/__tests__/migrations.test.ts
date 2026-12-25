import { generateMySQLDrizzleJson, generateMySQLMigration } from "drizzle-kit/api"
import { readFileSync } from "fs"
import * as path from "path"

import * as schema from "../schema"

const META = path.resolve(__dirname, "../../../drizzle/meta")

const readJson = <T>(file: string) => JSON.parse(readFileSync(path.join(META, file), "utf8")) as T

type Snapshot = Awaited<ReturnType<typeof generateMySQLDrizzleJson>>

describe("migrations", () => {
	it("cover every change to the Drizzle schema (if not, run pnpm --filter api db:generate)", async () => {
		const { entries } = readJson<{ entries: { idx: number }[] }>("_journal.json")
		const last = String(entries.at(-1)!.idx).padStart(4, "0")

		const changes = await generateMySQLMigration(
			readJson<Snapshot>(`${last}_snapshot.json`),
			await generateMySQLDrizzleJson(schema),
		)

		expect(changes).toEqual([])
	})
})
