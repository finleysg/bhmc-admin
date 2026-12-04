import { eq } from "drizzle-orm"

import type { EventPreparation, LibraryFolderContents, PublishedDocument } from "@repo/domain/types"

import {
	adminAuditEntry,
	integrationLog,
	libraryFile,
	libraryFileVersion,
	libraryFolder,
	libraryPublication,
	round,
	toDbString,
} from "../../src/database"
import { LibraryService } from "../../src/library"
import { PublicSiteService } from "../../src/public-site"
import { createTestApp, TestApp } from "./support/app"
import { closeTestDb, resetDb, testDb } from "./support/db"
import { createEvent, createUser, TestUser } from "./support/factories"

const PDF = (text: string) => Buffer.from(`%PDF-1.4\n% ${text}\n`)

type Upload = { filename: string; document?: PublishedDocument; error?: string }

describe("event documents in the library, published", () => {
	let t: TestApp
	let eventAdmin: TestUser
	let boardMember: TestUser
	const revalidate = jest.fn().mockResolvedValue(undefined)

	beforeAll(async () => {
		t = await createTestApp({ overrides: [[PublicSiteService, { revalidate }]] })
	})

	beforeEach(async () => {
		await resetDb()
		revalidate.mockClear()
		eventAdmin = await createUser({ roles: ["event-admin"] })
		boardMember = await createUser({ roles: ["board"] })
	})

	afterEach(() => t.app.get(LibraryService).textIndexingIdle())

	afterAll(async () => {
		await t.close()
		await closeTestDb()
	})

	async function upload(eventId: number, files: [name: string, data: Buffer][]): Promise<Upload[]> {
		let req = t.http(eventAdmin).post(`/events/${eventId}/documents/files`)
		for (const [name, data] of files) req = req.attach("files", data, name)
		const res = await req.expect(201)
		return res.body as Upload[]
	}

	it("files Golf Genius reports under Events / season / event, published with type and title", async () => {
		const evt = await createEvent({
			name: "Individual LG/LN",
			startDate: "2027-05-05",
			season: 2027,
		})

		const results = await upload(evt.id, [
			["2027-05-05 Teesheet.pdf", PDF("tee sheet")],
			["2027-05-05 East Flights.pdf", PDF("flights")],
		])

		expect(results.map((r) => [r.document?.documentType, r.document?.title])).toEqual([
			["T", "Teesheet"],
			["L", "East Flights"],
		])

		// The folders exist, unrestricted, and a board member sees the files there.
		const path = await testDb().select().from(libraryFolder)
		expect(path.map((f) => [f.name, f.restricted])).toEqual([
			["Events", 0],
			["2027", 0],
			["05-05 Individual LG-LN", 0],
		])
		const eventFolder = path[2]
		const contents = (
			await t.http(boardMember).get(`/library/folders/${eventFolder.id}`).expect(200)
		).body as LibraryFolderContents
		expect(contents.files.map((f) => f.name).sort()).toEqual([
			"2027-05-05 East Flights.pdf",
			"2027-05-05 Teesheet.pdf",
		])
		// The library shows each file is public, and how.
		expect(
			contents.files.map((f) => f.published).sort((a, b) => a!.title.localeCompare(b!.title)),
		).toEqual([
			{ title: "East Flights", documentType: "L", eventId: evt.id },
			{ title: "Teesheet", documentType: "T", eventId: evt.id },
		])

		const audited = await testDb()
			.select({ operation: adminAuditEntry.operation })
			.from(adminAuditEntry)
			.where(eq(adminAuditEntry.actorId, eventAdmin.id))
		expect(audited.map((a) => a.operation)).toEqual(
			expect.arrayContaining([
				"library.folder.create",
				"library.file.upload",
				"library.file.publish",
			]),
		)
	})

	it("lists and opens published documents for anyone, inline or as a download", async () => {
		const evt = await createEvent()
		const [{ document }] = await upload(evt.id, [["2027-05-05 Teesheet.pdf", PDF("tee sheet")]])

		const list = await t.http().get(`/public/events/${evt.id}/documents`).expect(200)
		expect(list.body).toEqual([expect.objectContaining({ id: document!.id, title: "Teesheet" })])

		const open = await t.http().get(`/public/library/${document!.id}`).expect(302)
		expect(open.headers.location).toMatch(/^https:\/\/storage\.test\/library\//)
		expect(open.headers.location).toContain("disposition=inline")
		expect(open.headers["cache-control"]).toBe("no-store")

		const download = await t.http().get(`/public/library/${document!.id}?download=1`).expect(302)
		expect(download.headers.location).toContain("disposition=attachment")
	})

	it("adds a new version when the same report is uploaded again", async () => {
		const evt = await createEvent()
		const [first] = await upload(evt.id, [["2027-05-05 Teesheet.pdf", PDF("v1")]])
		const [second] = await upload(evt.id, [["2027-05-05 Teesheet.pdf", PDF("v2")]])

		expect(second.document!.id).toBe(first.document!.id)
		expect(await testDb().select().from(libraryFile)).toHaveLength(1)
		expect(await testDb().select().from(libraryPublication)).toHaveLength(1)
	})

	it("keeps unpublished and trashed files private", async () => {
		const evt = await createEvent()
		const [{ document }] = await upload(evt.id, [["2027-05-05 Teesheet.pdf", PDF("tee sheet")]])

		await testDb()
			.update(libraryFile)
			.set({ deletedAt: "2027-01-01 00:00:00" })
			.where(eq(libraryFile.id, document!.id))
		await t.http().get(`/public/library/${document!.id}`).expect(404)
		expect((await t.http().get(`/public/events/${evt.id}/documents`).expect(200)).body).toEqual([])

		// Restored from Trash but unpublished: private again.
		await testDb()
			.update(libraryFile)
			.set({ deletedAt: null })
			.where(eq(libraryFile.id, document!.id))
		await testDb().delete(libraryPublication).where(eq(libraryPublication.fileId, document!.id))
		await t.http().get(`/public/library/${document!.id}`).expect(404)
	})

	it("reports a bad file without stopping the rest", async () => {
		const evt = await createEvent()

		const results = await upload(evt.id, [
			["notes.exe", Buffer.from("MZ not allowed")],
			["2027-05-05 Teesheet.pdf", PDF("tee sheet")],
		])

		expect(results[0].filename).toBe("notes.exe")
		expect(results[0].error).toBeTruthy()
		expect(results[0].document).toBeUndefined()
		expect(results[1].document?.documentType).toBe("T")
	})

	it("is for Event Admins", async () => {
		const evt = await createEvent()
		const member = await createUser()

		await t
			.http(member)
			.post(`/events/${evt.id}/documents/files`)
			.attach("files", PDF("x"), "Teesheet.pdf")
			.expect(403)
	})

	it("counts toward Ready to Play's documents step", async () => {
		const evt = await createEvent({ ggId: "9001" })
		await upload(evt.id, [
			["Teesheet.pdf", PDF("tee sheet")],
			["East Flights.pdf", PDF("flights")],
		])

		const prep = (await t.http(eventAdmin).get(`/events/${evt.id}/preparation`).expect(200))
			.body as EventPreparation
		const documents = prep.steps.find((s) => s.key === "documents")!

		expect(documents.state).toBe("done")
		expect(documents.detail).toContain("1 flights report")
	})
})

describe("published documents follow library changes", () => {
	let t: TestApp
	let eventAdmin: TestUser
	let docAdmin: TestUser
	const revalidate = jest.fn().mockResolvedValue(undefined)

	beforeAll(async () => {
		t = await createTestApp({ overrides: [[PublicSiteService, { revalidate }]] })
	})

	beforeEach(async () => {
		await resetDb()
		revalidate.mockClear()
		eventAdmin = await createUser({ roles: ["event-admin"] })
		docAdmin = await createUser({ roles: ["board", "document-admin"] })
	})

	afterEach(() => t.app.get(LibraryService).textIndexingIdle())

	afterAll(async () => {
		await t.close()
		await closeTestDb()
	})

	async function postTeeSheet(eventId: number): Promise<number> {
		const res = await t
			.http(eventAdmin)
			.post(`/events/${eventId}/documents/files`)
			.attach("files", PDF("tee sheet"), "Teesheet.pdf")
			.expect(201)
		return (res.body as Upload[])[0].document!.id
	}

	it("clears the public site's listings when a published file is trashed or restored", async () => {
		const evt = await createEvent()
		const fileId = await postTeeSheet(evt.id)
		revalidate.mockClear()

		await t.http(docAdmin).delete(`/library/files/${fileId}`).expect(204)
		expect(revalidate).toHaveBeenCalledWith(["documents"])

		revalidate.mockClear()
		await t.http(docAdmin).post(`/library/trash/file/${fileId}/restore`).send({}).expect(204)
		expect(revalidate).toHaveBeenCalledWith(["documents"])
	})

	it("leaves the public site alone for files that aren't published", async () => {
		const res = await t
			.http(docAdmin)
			.post("/library/folders/root/files")
			.attach("file", PDF("minutes"), "Minutes.pdf")
			.expect(201)
		const fileId = (res.body as { id: number }).id
		expect((res.body as { published: unknown }).published).toBeNull()
		revalidate.mockClear()

		await t.http(docAdmin).delete(`/library/files/${fileId}`).expect(204)

		expect(revalidate).not.toHaveBeenCalled()
	})

	it("judges a posted tee sheet by its current version, not a later rename", async () => {
		const hoursAgo = (h: number) => toDbString(new Date(Date.now() - h * 3_600_000))
		// Registration has opened and play is a week away, so Ready to Play applies.
		const playDate = new Date(Date.now() + 7 * 24 * 3_600_000).toISOString().slice(0, 10)
		const evt = await createEvent({
			ggId: "9001",
			startDate: playDate,
			season: Number(playDate.slice(0, 4)),
			signupStart: hoursAgo(48),
		})
		await testDb()
			.insert(round)
			.values({ eventId: evt.id, roundNumber: 1, roundDate: playDate, ggId: "9002" })
		const fileId = await postTeeSheet(evt.id)
		// The tee sheet was uploaded 5 hours ago, the tee sheet imported 2 hours ago...
		const [file] = await testDb().select().from(libraryFile).where(eq(libraryFile.id, fileId))
		await testDb()
			.update(libraryFileVersion)
			.set({ uploadedAt: hoursAgo(5) })
			.where(eq(libraryFileVersion.id, file.currentVersionId!))
		await testDb()
			.insert(integrationLog)
			.values({
				eventId: evt.id,
				actionName: "Import Teesheet",
				actionDate: new Date(Date.now() - 2 * 3_600_000),
				details: "{}",
				isSuccessful: 1,
				status: "complete",
			})
		// ...and then renamed, which touches the file but not its contents.
		await t
			.http(docAdmin)
			.patch(`/library/files/${fileId}`)
			.send({ name: "Teesheet (posted).pdf" })
			.expect(200)

		const prep = (await t.http(eventAdmin).get(`/events/${evt.id}/preparation`).expect(200))
			.body as EventPreparation

		expect(prep.readiness.findings.map((f) => f.code)).toContain("play-teesheet-document-stale")
	})
})
