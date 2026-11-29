import { mkdir, mkdtemp, rm, utimes, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import * as path from "node:path"

import { adminAuditEntry, libraryFile, libraryFileVersion, libraryFolder } from "../../src/database"
import { LibraryImporter, LibraryService } from "../../src/library"
import { createTestApp, TestApp } from "./support/app"
import { closeTestDb, resetDb, testDb } from "./support/db"
import { createUser, TestUser } from "./support/factories"

describe("library import script", () => {
	let t: TestApp
	let admin: TestUser
	let source: string

	const write = async (relative: string, contents: string | Buffer) => {
		const file = path.join(source, relative)
		await mkdir(path.dirname(file), { recursive: true })
		await writeFile(file, contents)
		return file
	}

	const run = (dryRun = false) =>
		t.app
			.get(LibraryImporter)
			.run({ source, into: "Archive/Box", actor: admin.email, dryRun })
			.finally(() => t.app.get(LibraryService).textIndexingIdle())

	beforeAll(async () => {
		t = await createTestApp()
	})

	beforeEach(async () => {
		await resetDb()
		admin = await createUser({ roles: ["board", "document-admin"] })
		source = await mkdtemp(path.join(tmpdir(), "library-import-"))
		const june = await write("Minutes/2026/June.txt", "june minutes")
		await utimes(june, new Date("2024-06-30T12:00:00Z"), new Date("2024-06-30T12:00:00Z"))
		await write("Minutes/notes.md", "# notes")
		await write("logo.svg", "<svg/>")
		await write("photo.png", "<html>not an image</html>")
		await write(".DS_Store", "junk")
		// Archive / Box / A / B is level 4, so C is too deep.
		await write("A/B/ok.txt", "level four")
		await write("A/B/C/deep.txt", "too deep")
	})

	afterEach(async () => {
		await rm(source, { recursive: true, force: true })
	})

	afterAll(async () => {
		await t.close()
		await closeTestDb()
	})

	it("reports a dry run and changes nothing", async () => {
		const report = await run(true)

		expect(report.folders).toEqual([
			"Archive",
			"Archive / Box",
			"Archive / Box / A",
			"Archive / Box / A / B",
			"Archive / Box / Minutes",
			"Archive / Box / Minutes / 2026",
		])
		expect(report.files).toEqual([
			"Archive / Box / A / B / ok.txt",
			"Archive / Box / Minutes / 2026 / June.txt",
			"Archive / Box / Minutes / notes.md",
		])
		expect(report.skipped.map((s) => [path.relative(source, s.path), s.reason])).toEqual([
			["A/B/C", "deeper than 4 folder levels"],
			["logo.svg", "logo.svg: .svg files are not allowed"],
			["photo.png", "photo.png: the contents are not a valid .png file"],
		])
		expect(await testDb().select().from(libraryFolder)).toEqual([])
		expect(await testDb().select().from(adminAuditEntry)).toEqual([])
		expect(t.storage.put).not.toHaveBeenCalled()
	})

	it("imports the tree, dated from the source files, and a re-run is a no-op", async () => {
		const first = await run()
		expect(first.files).toHaveLength(3)

		const folders = await testDb().select().from(libraryFolder)
		expect(folders.map((f) => f.name).sort()).toEqual([
			"2026",
			"A",
			"Archive",
			"B",
			"Box",
			"Minutes",
		])
		const versions = await testDb().select().from(libraryFileVersion)
		expect(versions.find((v) => v.originalFilename === "June.txt")?.uploadedAt).toBe(
			"2024-06-30 12:00:00.000000",
		)
		const audits = await testDb().select().from(adminAuditEntry)
		expect(audits.filter((a) => a.operation === "library.file.import")).toHaveLength(3)
		expect(audits.every((a) => a.client === "cli" && a.actorId === admin.id)).toBe(true)

		const again = await run()
		expect(again.folders).toEqual([])
		expect(again.files).toEqual([])
		expect(again.skipped.filter((s) => s.reason === "already imported")).toHaveLength(3)
		expect(await testDb().select().from(libraryFile)).toHaveLength(3)
	})

	it("keeps both when a different file already has the name, and still re-runs cleanly", async () => {
		await run()
		await write("Minutes/notes.md", "# changed notes")

		expect((await run()).files).toEqual(["Archive / Box / Minutes / notes.md"])
		const names = (await testDb().select().from(libraryFile)).map((f) => f.name).sort()
		expect(names).toContain("notes (2).md")
		expect((await run()).files).toEqual([])
	})

	it("refuses an actor who is not a document admin", async () => {
		const member = await createUser({ roles: ["board"] })
		await expect(
			t.app.get(LibraryImporter).run({ source, into: "Archive", actor: member.email }),
		).rejects.toThrow(/must be a document admin/)
	})
})
