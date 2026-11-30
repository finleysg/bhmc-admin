import {
	adminAuditEntry,
	announcement,
	announcementDocuments,
	clubDocumentCode,
	contentTag,
	document,
	documentTag,
	staticDocument,
} from "../../src/database"
import { createTestApp, TestApp } from "./support/app"
import { closeTestDb, resetDb, testDb } from "./support/db"
import { createEvent, createUser, TestUser } from "./support/factories"

const PDF = Buffer.from("%PDF-1.4 test")

describe("/documents", () => {
	let t: TestApp
	let eventAdmin: TestUser
	let clubAdmin: TestUser

	beforeAll(async () => {
		t = await createTestApp()
	})

	beforeEach(async () => {
		await resetDb()
		jest.clearAllMocks()
		eventAdmin = await createUser({ roles: ["event-admin"] })
		clubAdmin = await createUser({ roles: ["club-admin"] })
	})

	afterAll(async () => {
		await t.close()
		await closeTestDb()
	})

	function upload(user: TestUser, fields: Record<string, string>, filename = "results.pdf") {
		const req = t.http(user).post("/documents")
		for (const [k, v] of Object.entries(fields)) void req.field(k, v)
		return req.attach("file", PDF, { filename, contentType: "application/pdf" })
	}

	it("uploads an event document to media storage and records it", async () => {
		const event = await createEvent()

		const res = await upload(eventAdmin, {
			title: "Results",
			documentType: "R",
			year: "2027",
			eventId: String(event.id),
		})

		expect(res.status).toBe(201)
		expect(t.media.put).toHaveBeenCalledWith(
			"documents",
			2027,
			"results.pdf",
			expect.any(Buffer),
			"application/pdf",
		)
		expect(res.body).toMatchObject({
			title: "Results",
			documentType: "R",
			year: 2027,
			event: event.id,
			eventType: event.eventType,
			file: "https://media.test/documents/2027/results.pdf",
			createdBy: `${eventAdmin.firstName} ${eventAdmin.lastName}`,
		})
		const [row] = await testDb().select().from(document)
		expect(row).toMatchObject({ file: "documents/2027/results.pdf", eventId: event.id })
		const [entry] = await testDb().select().from(adminAuditEntry)
		expect(entry).toMatchObject({
			operation: "document.create",
			entityType: "document",
			entityId: row.id,
			eventId: event.id,
		})
	})

	it("requires a file and valid fields", async () => {
		const noFile = await t
			.http(clubAdmin)
			.post("/documents")
			.send({ title: "x", documentType: "O", year: 2027 })
		expect(noFile.status).toBe(400)

		const badType = await upload(clubAdmin, { title: "x", documentType: "Q", year: "2027" })
		expect(badType.status).toBe(400)
		expect(t.media.put).not.toHaveBeenCalled()
	})

	it("lists documents for an event", async () => {
		const event = await createEvent()
		await upload(eventAdmin, {
			title: "Tee times",
			documentType: "T",
			year: "2027",
			eventId: String(event.id),
		})
		await upload(clubAdmin, { title: "Bylaws", documentType: "O", year: "2027" })

		const res = await t.http(eventAdmin).get(`/documents?eventId=${event.id}`)

		expect(res.status).toBe(200)
		expect(res.body).toMatchObject({ total: 1, page: 1, pageSize: 25 })
		expect((res.body as { items: { title: string }[] }).items.map((d) => d.title)).toEqual([
			"Tee times",
		])
	})

	it("pages and searches documents, and refuses a page size it doesn't offer", async () => {
		for (const title of ["Results A", "Results B", "Flyer"]) {
			await upload(clubAdmin, { title, documentType: "O", year: "2027" }, `${title}.pdf`)
		}

		const searched = await t.http(clubAdmin).get("/documents?q=results&page=1&pageSize=25")
		const second = await t.http(clubAdmin).get("/documents?page=2&pageSize=25")
		const bad = await t.http(clubAdmin).get("/documents?pageSize=30")

		expect(searched.body).toMatchObject({ total: 2 })
		expect(second.body).toMatchObject({ items: [], total: 3, page: 2 })
		expect(bad.status).toBe(400)
	})

	it("updates details without a new file, and audits only what changed", async () => {
		const created = await upload(clubAdmin, { title: "Bylaws", documentType: "O", year: "2027" })
		const id = (created.body as { id: number }).id

		const res = await t.http(clubAdmin).patch(`/documents/${id}`).send({ title: "Club Bylaws" })
		const same = await t.http(clubAdmin).patch(`/documents/${id}`).send({ title: "Club Bylaws" })

		expect(res.status).toBe(200)
		expect(same.status).toBe(200)
		expect(res.body).toMatchObject({
			title: "Club Bylaws",
			file: "https://media.test/documents/2027/results.pdf",
		})
		const entries = await testDb().select().from(adminAuditEntry)
		expect(entries.map((e) => [e.operation, e.changes])).toEqual([
			["document.create", expect.anything()],
			["document.update", { title: { before: "Bylaws", after: "Club Bylaws" } }],
		])
	})

	it("keeps a document's event when a change leaves the event out", async () => {
		const event = await createEvent()
		const created = await upload(eventAdmin, {
			title: "Results",
			documentType: "R",
			year: "2027",
			eventId: String(event.id),
		})
		const id = (created.body as { id: number }).id

		const json = await t.http(eventAdmin).patch(`/documents/${id}`).send({ title: "Final results" })
		const multipart = await t
			.http(eventAdmin)
			.patch(`/documents/${id}`)
			.field("title", "Results v2")
		const cleared = await t.http(eventAdmin).patch(`/documents/${id}`).field("eventId", "")

		expect(json.body).toMatchObject({ title: "Final results", event: event.id })
		expect(multipart.body).toMatchObject({ title: "Results v2", event: event.id })
		expect(cleared.body).toMatchObject({ event: null })
	})

	it("stores a long file name under a key that fits its column", async () => {
		const res = await upload(
			clubAdmin,
			{ title: "Long", documentType: "O", year: "2027" },
			`${"a".repeat(120)}.pdf`,
		)

		expect(res.status).toBe(201)
		const [row] = await testDb().select().from(document)
		expect(row.file!.length).toBeLessThanOrEqual(100)
		expect(row.file!.endsWith(".pdf")).toBe(true)
	})

	it("deletes a tagged document with its tag links", async () => {
		const created = await upload(clubAdmin, { title: "Tagged", documentType: "O", year: "2027" })
		const id = (created.body as { id: number }).id
		const [tag] = await testDb().insert(contentTag).values({ name: "Board" })
		await testDb().insert(documentTag).values({ documentId: id, tagId: tag.insertId })

		const res = await t.http(clubAdmin).delete(`/documents/${id}`)

		expect(res.status).toBe(204)
		expect(await testDb().select().from(documentTag)).toEqual([])
	})

	it("replaces a document's file", async () => {
		const created = await upload(clubAdmin, { title: "Bylaws", documentType: "O", year: "2027" })
		const id = (created.body as { id: number }).id

		const res = await t
			.http(clubAdmin)
			.patch(`/documents/${id}`)
			.attach("file", PDF, { filename: "bylaws-2.pdf", contentType: "application/pdf" })

		expect(res.status).toBe(200)
		expect(res.body).toMatchObject({ file: "https://media.test/documents/2027/bylaws-2.pdf" })
	})

	it("deletes a document and audits it", async () => {
		const created = await upload(clubAdmin, { title: "Bylaws", documentType: "O", year: "2027" })
		const id = (created.body as { id: number }).id

		const res = await t.http(clubAdmin).delete(`/documents/${id}`)

		expect(res.status).toBe(204)
		expect(await testDb().select().from(document)).toEqual([])
		const entries = await testDb().select().from(adminAuditEntry)
		const deleted = entries.at(-1)!
		expect(deleted.operation).toBe("document.delete")
		expect(deleted.changes).toMatchObject({ title: { before: "Bylaws", after: null } })
	})

	it("refuses to delete a document a club document or announcement links", async () => {
		await testDb()
			.insert(clubDocumentCode)
			.values({ code: "BYLAW", displayName: "Bylaws", location: "" })
		const a = await upload(clubAdmin, { title: "Bylaws", documentType: "O", year: "2027" })
		const b = await upload(clubAdmin, { title: "Flyer", documentType: "O", year: "2027" })
		const aId = (a.body as { id: number }).id
		const bId = (b.body as { id: number }).id
		await t.http(clubAdmin).post("/static-documents").send({ code: "BYLAW", documentId: aId })
		const [news] = await testDb().insert(announcement).values({
			title: "News",
			text: "x",
			starts: "2027-01-01 00:00:00",
			expires: "2027-12-31 00:00:00",
			visibility: "A",
		})
		await testDb()
			.insert(announcementDocuments)
			.values({ announcementId: news.insertId, documentId: bId })

		expect((await t.http(clubAdmin).delete(`/documents/${aId}`)).status).toBe(409)
		expect((await t.http(clubAdmin).delete(`/documents/${bId}`)).status).toBe(409)
		expect(await testDb().select().from(document)).toHaveLength(2)
	})

	it("is for Event Admins and Club Admins only", async () => {
		const member = await createUser()

		expect((await t.http(member).get("/documents")).status).toBe(403)
		expect((await upload(member, { title: "x", documentType: "O", year: "2027" })).status).toBe(403)
		expect((await t.http().get("/documents")).status).toBe(401)
	})
})

describe("/static-documents", () => {
	let t: TestApp
	let clubAdmin: TestUser

	beforeAll(async () => {
		t = await createTestApp()
	})

	beforeEach(async () => {
		await resetDb()
		clubAdmin = await createUser({ roles: ["club-admin"] })
		await testDb()
			.insert(clubDocumentCode)
			.values([
				{ code: "BYLAW", displayName: "Bylaws", location: "About" },
				{ code: "CUP", displayName: "Dam Cup", location: "Dam Cup" },
			])
	})

	afterAll(async () => {
		await t.close()
		await closeTestDb()
	})

	async function createDocument(title: string): Promise<number> {
		const res = await t
			.http(clubAdmin)
			.post("/documents")
			.field("title", title)
			.field("documentType", "O")
			.field("year", "2027")
			.attach("file", PDF, { filename: `${title}.pdf`, contentType: "application/pdf" })
		return (res.body as { id: number }).id
	}

	it("lists the codes with the documents filling them, and shows one code", async () => {
		const doc = await createDocument("bylaws")
		await t.http(clubAdmin).post("/static-documents").send({ code: "BYLAW", documentId: doc })

		const res = await t.http(clubAdmin).get("/club-document-codes")
		const searched = await t.http(clubAdmin).get("/club-document-codes?q=dam")
		const one = await t.http(clubAdmin).get("/club-document-codes/CUP")
		const missing = await t.http(clubAdmin).get("/club-document-codes/NOPE")

		expect(res.status).toBe(200)
		expect(res.body).toMatchObject({
			total: 2,
			items: [
				{ code: "BYLAW", staticDocumentId: expect.any(Number) as number, document: { id: doc } },
				{ code: "CUP", staticDocumentId: null, document: null },
			],
		})
		expect((searched.body as { items: { code: string }[] }).items.map((c) => c.code)).toEqual([
			"CUP",
		])
		expect(one.body).toMatchObject({ code: "CUP", displayName: "Dam Cup", document: null })
		expect(missing.status).toBe(404)
	})

	it("fills a code, replaces its document, and empties it, auditing each", async () => {
		const first = await createDocument("bylaws")
		const second = await createDocument("bylaws-2")

		const created = await t
			.http(clubAdmin)
			.post("/static-documents")
			.send({ code: "BYLAW", documentId: first })
		const id = (created.body as { id: number }).id
		const replaced = await t
			.http(clubAdmin)
			.put(`/static-documents/${id}`)
			.send({ documentId: second })
		const listed = await t.http(clubAdmin).get("/static-documents")
		const removed = await t.http(clubAdmin).delete(`/static-documents/${id}`)

		expect(created.status).toBe(201)
		expect(created.body).toMatchObject({ code: "BYLAW", document: { id: first } })
		expect(replaced.body).toMatchObject({ code: "BYLAW", document: { id: second } })
		expect(listed.body).toEqual([expect.objectContaining({ id, code: "BYLAW" })])
		expect(removed.status).toBe(204)
		expect(await testDb().select().from(staticDocument)).toEqual([])
		const entries = await testDb().select().from(adminAuditEntry)
		expect(
			entries.filter((e) => e.entityType === "static_document").map((e) => e.operation),
		).toEqual(["static-document.create", "static-document.update", "static-document.delete"])
	})

	it("renames a code and moves it, but never changes the code itself", async () => {
		const renamed = await t
			.http(clubAdmin)
			.patch("/club-document-codes/CUP")
			.send({ displayName: "Dam Cup Rules", code: "X" })
		const unchanged = await t
			.http(clubAdmin)
			.patch("/club-document-codes/CUP")
			.send({ displayName: "Dam Cup Rules" })
		const blank = await t.http(clubAdmin).patch("/club-document-codes/CUP").send({ location: " " })
		const missing = await t
			.http(clubAdmin)
			.patch("/club-document-codes/NOPE")
			.send({ displayName: "Nope" })

		expect(renamed.body).toMatchObject({
			code: "CUP",
			displayName: "Dam Cup Rules",
			location: "Dam Cup",
		})
		expect(unchanged.status).toBe(200)
		expect(blank.status).toBe(400)
		expect(missing.status).toBe(404)
		const entries = await testDb().select().from(adminAuditEntry)
		expect(entries.map((e) => [e.operation, e.changes])).toEqual([
			["club-document-code.update", { displayName: { before: "Dam Cup", after: "Dam Cup Rules" } }],
		])
	})

	it("refuses an unknown code, a filled code, and a missing document", async () => {
		const doc = await createDocument("bylaws")
		await t.http(clubAdmin).post("/static-documents").send({ code: "BYLAW", documentId: doc })

		const unknown = await t
			.http(clubAdmin)
			.post("/static-documents")
			.send({ code: "NOPE", documentId: doc })
		const filled = await t
			.http(clubAdmin)
			.post("/static-documents")
			.send({ code: "BYLAW", documentId: doc })
		const missing = await t
			.http(clubAdmin)
			.post("/static-documents")
			.send({ code: "CUP", documentId: 9999 })

		expect(unknown.status).toBe(400)
		expect(filled.status).toBe(409)
		expect(missing.status).toBe(400)
	})

	it("is for Club Admins only", async () => {
		const eventAdmin = await createUser({ roles: ["event-admin"] })

		expect((await t.http(eventAdmin).get("/static-documents")).status).toBe(403)
		expect((await t.http(eventAdmin).get("/club-document-codes")).status).toBe(403)
	})
})
