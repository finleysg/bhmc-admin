import { eq } from "drizzle-orm"

import type { LibraryFolderNode, LibraryTrashItem } from "@repo/domain/types"

import {
	adminAuditEntry,
	libraryFile,
	libraryFileTag,
	libraryFileText,
	libraryFileVersion,
	libraryFolder,
} from "../../src/database"
import { LibraryService } from "../../src/library"
import { createTestApp, TestApp } from "./support/app"
import { closeTestDb, resetDb, testDb } from "./support/db"
import { createUser, TestUser } from "./support/factories"

const PDF = (text: string) => Buffer.from(`%PDF-1.4\n% ${text}\n`)
const TXT = (text: string) => Buffer.from(text)
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])

const audits = () => testDb().select().from(adminAuditEntry)

/** The response fields these tests read (supertest types bodies as any). */
interface Json {
	id: number
	name: string
	url: string
	message: string
	fileCount: number
	folder: { roles: string[] | null }
	folders: { id: number }[]
	files: { id: number }[]
	path: { id: number; name: string }[]
	tags: { name: string }[]
	versions: { version: number }[]
	file: { id: number }
	snippet: string | null
	userId: number
}
const json = (res: { body: unknown }) => res.body as Json
const list = (res: { body: unknown }) => res.body as Json[]

/** Waits for the post-commit text extraction of a file's current version. */
async function textIndexed(fileId: number): Promise<void> {
	for (let i = 0; i < 100; i++) {
		const [row] = await testDb()
			.select({ id: libraryFileText.id })
			.from(libraryFileText)
			.innerJoin(libraryFile, eq(libraryFile.currentVersionId, libraryFileText.versionId))
			.where(eq(libraryFile.id, fileId))
		if (row) return
		await new Promise((r) => setTimeout(r, 50))
	}
	throw new Error(`No text indexed for file ${fileId}`)
}

describe("Document Library", () => {
	let t: TestApp
	/** Board + Document Admin: a document admin. */
	let admin: TestUser
	/** Board + Club Admin: sees folders restricted to Club Admin, but not a document admin. */
	let member: TestUser
	/** Board only. */
	let otherMember: TestUser
	/** Club Admin without Board. */
	let clubAdmin: TestUser

	beforeAll(async () => {
		t = await createTestApp()
	})

	beforeEach(async () => {
		await resetDb()
		t.storage.put.mockClear()
		admin = await createUser({ roles: ["board", "document-admin"] })
		member = await createUser({ roles: ["board", "club-admin"] })
		otherMember = await createUser({ roles: ["board"] })
		clubAdmin = await createUser({ roles: ["club-admin"] })
	})

	// Extraction runs after each upload commits; let it finish before the next reset.
	afterEach(() => t.app.get(LibraryService).textIndexingIdle())

	afterAll(async () => {
		await t.close()
		await closeTestDb()
	})

	const folder = async (name: string, parentId: number | null = null) => {
		const res = await t.http(admin).post("/library/folders").send({ name, parentId })
		expect(res.status).toBe(201)
		return res.body as LibraryFolderNode
	}

	const upload = (
		user: TestUser,
		folderId: number | "root",
		name: string,
		data: Buffer,
		onConflict?: string,
	) => {
		const req = t.http(user).post(`/library/folders/${folderId}/files`).attach("file", data, name)
		return onConflict ? req.field("onConflict", onConflict) : req
	}

	const restrict = (folderId: number, roles: string[], restricted = true) =>
		t.http(admin).put(`/library/folders/${folderId}/access`).send({ restricted, roles })

	describe("happy path", () => {
		it("lets a board member browse, upload, add a version, tag, search, and filter by tag", async () => {
			const minutes = await folder("Minutes")

			const up = await upload(
				member,
				minutes.id,
				"June meeting.txt",
				TXT("Approved the greens budget"),
			)
			expect(up.status).toBe(201)
			expect(up.body).toMatchObject({ name: "June meeting.txt", version: 1, versionCount: 1 })
			const fileId = json(up).id
			expect(t.storage.put).toHaveBeenCalledWith(
				expect.stringMatching(/^library\/[0-9a-f-]{36}$/),
				expect.any(Buffer),
				"text/plain",
			)

			const tree = await t.http(member).get("/library/folders")
			expect(tree.body).toEqual({
				folders: [{ id: minutes.id, name: "Minutes", parentId: null, restricted: false }],
				isDocumentAdmin: false,
			})
			const contents = await t.http(member).get(`/library/folders/${minutes.id}`)
			expect(contents.body).toMatchObject({
				path: [{ id: minutes.id, name: "Minutes" }],
				files: [{ id: fileId, name: "June meeting.txt", updatedBy: `Test ${member.lastName}` }],
			})

			const v2 = await t
				.http(member)
				.post(`/library/files/${fileId}/versions`)
				.attach("file", TXT("Approved the greens budget and the clubhouse lease"), "june v2.txt")
			expect(v2.body).toMatchObject({ version: 2, versionCount: 2 })

			const tags = await t
				.http(member)
				.put(`/library/files/${fileId}/tags`)
				.send({ names: ["Minutes", " 2026 ", "minutes"] })
			expect(list(tags).map((tag: { name: string }) => tag.name)).toEqual(["2026", "Minutes"])

			await textIndexed(fileId)
			const search = await t.http(member).get("/library/search?q=clubhouse")
			expect(list(search)).toHaveLength(1)
			expect(list(search)[0]).toMatchObject({
				file: { id: fileId },
				path: [{ id: minutes.id, name: "Minutes" }],
			})
			expect(list(search)[0].snippet).toContain("clubhouse lease")
			const byName = await t.http(member).get("/library/search?q=June")
			expect(list(byName).map((r: { file: { id: number } }) => r.file.id)).toEqual([fileId])

			const tagged = await t.http(member).get("/library/search?tag=MINUTES&q=greens")
			expect(list(tagged).map((r: { file: { id: number } }) => r.file.id)).toEqual([fileId])
			expect((await t.http(member).get("/library/search?tag=budget")).body).toEqual([])

			const detail = await t.http(member).get(`/library/files/${fileId}`)
			expect(detail.body).toMatchObject({
				preview: null,
				versions: [
					{ version: 2, originalFilename: "june v2.txt" },
					{ version: 1, originalFilename: "June meeting.txt" },
				],
				tags: [{ name: "2026" }, { name: "Minutes" }],
			})
		})

		it("issues 5-minute signed links, inline only for PDFs and images", async () => {
			const pdf = await upload(member, "root", "Bylaws.pdf", PDF("bylaws"))
			const txt = await upload(member, "root", "notes.txt", TXT("notes"))

			const inline = await t
				.http(member)
				.get(`/library/files/${json(pdf).id}/versions/1/url?disposition=inline`)
			expect(json(inline).url).toContain("disposition=inline")
			expect(json(inline).url).toContain("contentType=application%2Fpdf")
			const forced = await t
				.http(member)
				.get(`/library/files/${json(txt).id}/versions/1/url?disposition=inline`)
			expect(json(forced).url).toContain("disposition=attachment")
			expect(t.storage.signedUrl).toHaveBeenCalledWith(
				expect.any(String),
				"notes.txt",
				"text/plain",
				"attachment",
			)
			expect(
				(await t.http(member).get(`/library/files/${json(pdf).id}/versions/9/url`)).status,
			).toBe(404)
		})

		it("keeps UTF-8 file names", async () => {
			const res = await upload(member, "root", "Procès-verbal – 2026.txt", TXT("x"))
			expect(json(res).name).toBe("Procès-verbal – 2026.txt")
		})
	})

	describe("name conflicts", () => {
		it("asks, then adds a new version or keeps both with a (2) suffix", async () => {
			const first = await upload(member, "root", "Budget.pdf", PDF("one"))

			const conflict = await upload(member, "root", "budget.PDF", PDF("two"))
			expect(conflict.status).toBe(409)
			expect(conflict.body).toMatchObject({
				conflict: { fileId: json(first).id, name: "Budget.pdf" },
			})

			const version = await upload(member, "root", "budget.PDF", PDF("two"), "version")
			expect(version.body).toMatchObject({ id: json(first).id, name: "Budget.pdf", version: 2 })

			const both = await upload(member, "root", "Budget.pdf", PDF("three"), "keep-both")
			expect(json(both).name).toBe("Budget (2).pdf")
		})

		it("refuses renames and moves onto a taken name", async () => {
			const minutes = await folder("Minutes")
			const a = await upload(member, minutes.id, "a.txt", TXT("a"))
			await upload(member, minutes.id, "b.txt", TXT("b"))
			const rootB = await upload(member, "root", "B.TXT", TXT("b"))

			const rename = await t
				.http(admin)
				.patch(`/library/files/${json(a).id}`)
				.send({ name: "B.txt" })
			expect(rename.status).toBe(409)
			const move = await t
				.http(admin)
				.patch(`/library/files/${json(rootB).id}`)
				.send({ folderId: minutes.id })
			expect(move.status).toBe(409)
			expect(json(move).message).toMatch(/already exists/)

			const ok = await t
				.http(admin)
				.patch(`/library/files/${json(a).id}`)
				.send({ name: "c.txt" })
			expect(json(ok).name).toBe("c.txt")
		})

		it("refuses a new version of a different type", async () => {
			const pdf = await upload(member, "root", "Bylaws.pdf", PDF("x"))
			const res = await t
				.http(member)
				.post(`/library/files/${json(pdf).id}/versions`)
				.attach("file", TXT("x"), "Bylaws.txt")
			expect(res.status).toBe(400)
		})
	})

	describe("permissions", () => {
		it("refuses a Club Admin who is not on the board", async () => {
			expect((await t.http(clubAdmin).get("/library/folders")).status).toBe(403)
			expect((await upload(clubAdmin, "root", "a.txt", TXT("a"))).status).toBe(403)
		})

		it("refuses document-admin work to a board member without Document Admin", async () => {
			const f = await folder("Minutes")
			const file = await upload(member, f.id, "a.txt", TXT("a"))
			await t
				.http(member)
				.put(`/library/files/${json(file).id}/tags`)
				.send({ names: ["x"] })
			const tagId = list(await t.http(member).get("/library/tags"))[0].id

			const calls = [
				t.http(member).post("/library/folders").send({ name: "New", parentId: null }),
				t.http(member).patch(`/library/folders/${f.id}`).send({ name: "Renamed" }),
				t.http(member).delete(`/library/folders/${f.id}`),
				t.http(member).put(`/library/folders/${f.id}/access`).send({ restricted: true, roles: [] }),
				t
					.http(member)
					.patch(`/library/files/${json(file).id}`)
					.send({ name: "b.txt" }),
				t.http(member).delete(`/library/files/${json(file).id}`),
				t.http(member).post(`/library/files/${json(file).id}/restore-version/1`),
				t.http(member).patch(`/library/tags/${tagId}`).send({ name: "y" }),
				t.http(member).post(`/library/tags/${tagId}/merge`).send({ intoId: tagId }),
				t.http(member).delete(`/library/tags/${tagId}`),
				t.http(member).get("/library/trash"),
			]
			for (const res of await Promise.all(calls)) expect(res.status).toBe(403)
		})

		it("treats Board + Club Admin as a plain member, not a document admin", async () => {
			const boardClubAdmin = await createUser({ roles: ["board", "club-admin"] })
			expect((await t.http(boardClubAdmin).get("/library/folders")).status).toBe(200)
			expect((await t.http(boardClubAdmin).get("/library/trash")).status).toBe(403)
		})

		it("gives Document Admin without Board no library access", async () => {
			const docAdminOnly = await createUser({ roles: ["document-admin"] })
			expect((await t.http(docAdminOnly).get("/library/folders")).status).toBe(403)
		})

		it("ends access on the next request when the Board role is removed", async () => {
			expect((await t.http(member).get("/library/folders")).status).toBe(200)
			const removed = { ...member, groups: [] }
			expect((await t.http(removed).get("/library/folders")).status).toBe(403)
		})
	})

	describe("restricted folders", () => {
		it("are invisible to non-members everywhere", async () => {
			const exec = await folder("Executive")
			const inner = await folder("Personnel", exec.id)
			const file = await upload(admin, inner.id, "Salaries secret.txt", TXT("salaries secret"))
			await t
				.http(admin)
				.put(`/library/files/${json(file).id}/tags`)
				.send({ names: ["hr"] })
			expect((await restrict(exec.id, ["club-admin"])).status).toBe(200)
			await textIndexed(json(file).id)
			const outsider = otherMember

			expect(json(await t.http(outsider).get("/library/folders")).folders).toEqual([])
			expect((await t.http(outsider).get(`/library/folders/${exec.id}`)).status).toBe(404)
			expect((await t.http(outsider).get(`/library/folders/${inner.id}`)).status).toBe(404)
			expect((await t.http(outsider).get(`/library/files/${json(file).id}`)).status).toBe(404)
			expect(
				(await t.http(outsider).get(`/library/files/${json(file).id}/versions/1/url`)).status,
			).toBe(404)
			expect((await t.http(outsider).get("/library/search?q=salaries")).body).toEqual([])
			expect((await t.http(outsider).get("/library/search?tag=hr")).body).toEqual([])
			expect((await t.http(outsider).get("/library/tags")).body).toEqual([
				expect.objectContaining({ name: "hr", fileCount: 0 }),
			])
			expect((await upload(outsider, inner.id, "x.txt", TXT("x"))).status).toBe(404)
			expect(
				(
					await t
						.http(outsider)
						.put(`/library/files/${json(file).id}/tags`)
						.send({ names: [] })
				).status,
			).toBe(404)

			// A holder of the role sees it all; document admins always do.
			expect((await t.http(member).get("/library/search?q=salaries")).body).toHaveLength(1)
			expect(list(await t.http(member).get("/library/tags"))[0].fileCount).toBe(1)
			expect(json(await t.http(admin).get(`/library/folders/${exec.id}`)).folder).toMatchObject({
				restricted: true,
				roles: ["club-admin"],
			})
			expect(json(await t.http(member).get(`/library/folders/${exec.id}`)).folder.roles).toBeNull()
		})

		it("require a role of every restricted ancestor", async () => {
			const both = await createUser({ roles: ["board", "club-admin", "event-admin"] })
			const exec = await folder("Executive")
			const inner = await folder("Personnel", exec.id)
			await restrict(exec.id, ["club-admin", "event-admin"])
			await restrict(inner.id, ["event-admin"])

			const seen = (u: TestUser) =>
				t
					.http(u)
					.get("/library/folders")
					.then((r) => json(r).folders.map((f: { id: number }) => f.id))
			expect(await seen(member)).toEqual([exec.id])
			expect(await seen(both)).toEqual([exec.id, inner.id])
			expect(await seen(otherMember)).toEqual([])
		})

		it("accept only Club Admin and Event Admin, and open again when the restriction is lifted", async () => {
			const exec = await folder("Executive")
			for (const roles of [["board"], ["document-admin"], ["nobody"]]) {
				expect((await restrict(exec.id, roles)).status).toBe(400)
			}
			await restrict(exec.id, ["club-admin"])
			expect((await t.http(otherMember).get(`/library/folders/${exec.id}`)).status).toBe(404)
			await restrict(exec.id, ["club-admin"], false)
			expect((await t.http(otherMember).get(`/library/folders/${exec.id}`)).status).toBe(200)
		})
	})

	describe("folders", () => {
		it("nest at most 4 levels, and never inside themselves", async () => {
			const one = await folder("1")
			const two = await folder("2", one.id)
			const three = await folder("3", two.id)
			const four = await folder("4", three.id)
			const five = await t
				.http(admin)
				.post("/library/folders")
				.send({ name: "5", parentId: four.id })
			expect(five.status).toBe(400)

			const other = await folder("Other")
			const child = await folder("Child", other.id)
			// Other (2 levels) under 3 would reach level 5.
			expect(
				(await t.http(admin).patch(`/library/folders/${other.id}`).send({ parentId: three.id }))
					.status,
			).toBe(400)
			expect(
				(await t.http(admin).patch(`/library/folders/${other.id}`).send({ parentId: child.id }))
					.status,
			).toBe(400)
			expect(
				(await t.http(admin).patch(`/library/folders/${other.id}`).send({ parentId: two.id }))
					.status,
			).toBe(200)
		})

		it("have unique names among their siblings", async () => {
			await folder("Minutes")
			const dup = await t
				.http(admin)
				.post("/library/folders")
				.send({ name: "minutes", parentId: null })
			expect(dup.status).toBe(409)
		})
	})

	describe("tags", () => {
		it("merge by re-pointing links and dropping duplicates", async () => {
			const a = await upload(member, "root", "a.txt", TXT("a"))
			const b = await upload(member, "root", "b.txt", TXT("b"))
			await t
				.http(member)
				.put(`/library/files/${json(a).id}/tags`)
				.send({ names: ["Minutes", "mins"] })
			await t
				.http(member)
				.put(`/library/files/${json(b).id}/tags`)
				.send({ names: ["mins"] })
			const tags = (await t.http(admin).get("/library/tags")).body as { id: number; name: string }[]
			const minutes = tags.find((tag) => tag.name === "Minutes")!
			const mins = tags.find((tag) => tag.name === "mins")!

			const res = await t
				.http(admin)
				.post(`/library/tags/${mins.id}/merge`)
				.send({ intoId: minutes.id })
			expect(res.status).toBe(204)

			expect((await t.http(admin).get("/library/tags")).body).toEqual([
				{ id: minutes.id, name: "Minutes", fileCount: 2 },
			])
			expect(await testDb().select().from(libraryFileTag)).toHaveLength(2)
		})

		it("rename (refusing another tag's name, ignoring case) and delete", async () => {
			const a = await upload(member, "root", "a.txt", TXT("a"))
			await t
				.http(member)
				.put(`/library/files/${json(a).id}/tags`)
				.send({ names: ["budget", "2026"] })
			const tags = (await t.http(admin).get("/library/tags")).body as { id: number; name: string }[]
			const budget = tags.find((tag) => tag.name === "budget")!

			expect(
				(await t.http(admin).patch(`/library/tags/${budget.id}`).send({ name: "2026" })).status,
			).toBe(409)
			expect(
				(await t.http(admin).patch(`/library/tags/${budget.id}`).send({ name: "Budget" })).body,
			).toEqual({
				id: budget.id,
				name: "Budget",
			})
			expect((await t.http(admin).delete(`/library/tags/${budget.id}`)).status).toBe(204)
			expect(json(await t.http(member).get(`/library/files/${json(a).id}`)).tags).toEqual([
				expect.objectContaining({ name: "2026" }),
			])
		})
	})

	describe("audit", () => {
		it("records each write", async () => {
			const f = await folder("Minutes")
			const file = await upload(member, f.id, "a.txt", TXT("a"))
			await t
				.http(member)
				.put(`/library/files/${json(file).id}/tags`)
				.send({ names: ["x"] })
			await restrict(f.id, ["club-admin"])

			expect((await audits()).map((a) => a.operation)).toEqual([
				"library.folder.create",
				"library.file.upload",
				"library.file.tags",
				"library.folder.access",
			])
			const [, , tags, access] = await audits()
			expect(tags).toMatchObject({
				actorId: member.id,
				entityType: "library_file",
				entityId: json(file).id,
				changes: { tags: { before: [], after: ["x"] } },
			})
			expect(access.changes).toEqual({
				restricted: { before: false, after: true },
				roles: { before: [], after: ["club-admin"] },
			})
		})

		it("rolls back the change when the audit entry cannot be written", async () => {
			const ghost = { ...admin, id: 999999 }
			const res = await t
				.http(ghost)
				.post("/library/folders")
				.send({ name: "Minutes", parentId: null })
			expect(res.ok).toBe(false)
			expect(await testDb().select().from(libraryFolder)).toEqual([])

			const f = await folder("Minutes")
			const up = await upload({ ...member, id: 999999 }, f.id, "a.txt", TXT("a"))
			expect(up.ok).toBe(false)
			expect(await testDb().select().from(libraryFile)).toEqual([])
			expect(await testDb().select().from(libraryFileVersion)).toEqual([])
			expect(await audits()).toHaveLength(1)
		})
	})

	describe("trash", () => {
		it("trashes a folder's subtree as one batch, and restores it", async () => {
			const minutes = await folder("Minutes")
			const y2026 = await folder("2026", minutes.id)
			const file = await upload(member, y2026.id, "June.txt", TXT("june greens"))
			await t
				.http(member)
				.put(`/library/files/${json(file).id}/tags`)
				.send({ names: ["june"] })
			await textIndexed(json(file).id)

			expect((await t.http(admin).delete(`/library/folders/${minutes.id}`)).status).toBe(204)

			expect(json(await t.http(member).get("/library/folders")).folders).toEqual([])
			expect((await t.http(member).get(`/library/files/${json(file).id}`)).status).toBe(404)
			expect((await t.http(member).get("/library/search?q=greens")).body).toEqual([])
			expect((await t.http(member).get("/library/search?tag=june")).body).toEqual([])
			const trash = (await t.http(admin).get("/library/trash")).body as LibraryTrashItem[]
			expect(trash).toEqual([
				expect.objectContaining({
					type: "folder",
					id: minutes.id,
					location: "",
					parentInTrash: false,
					deletedBy: `Test ${admin.lastName}`,
				}),
			])

			expect(
				(await t.http(admin).post(`/library/trash/folder/${minutes.id}/restore`).send({})).status,
			).toBe(204)
			expect(json(await t.http(member).get(`/library/files/${json(file).id}`)).path).toEqual([
				{ id: minutes.id, name: "Minutes" },
				{ id: y2026.id, name: "2026" },
			])
			expect((await t.http(admin).get("/library/trash")).body).toEqual([])
		})

		it("restores an item whose parent is still in Trash to the root", async () => {
			const minutes = await folder("Minutes")
			const file = await upload(member, minutes.id, "June.txt", TXT("june"))
			await t.http(admin).delete(`/library/files/${json(file).id}`)
			await t.http(admin).delete(`/library/folders/${minutes.id}`)

			const trash = (await t.http(admin).get("/library/trash")).body as LibraryTrashItem[]
			expect(trash.find((i) => i.type === "file")).toMatchObject({
				location: "Minutes",
				parentInTrash: true,
			})

			await t
				.http(admin)
				.post(`/library/trash/file/${json(file).id}/restore`)
				.send({})
			const root = await t.http(member).get("/library/folders/root")
			expect(json(root).files.map((f: { id: number }) => f.id)).toEqual([json(file).id])
		})

		it("refuses a restore onto a taken name", async () => {
			const file = await upload(member, "root", "June.txt", TXT("june"))
			await t.http(admin).delete(`/library/files/${json(file).id}`)
			await upload(member, "root", "June.txt", TXT("new june"))

			expect(
				(
					await t
						.http(admin)
						.post(`/library/trash/file/${json(file).id}/restore`)
						.send({})
				).status,
			).toBe(409)
		})
	})

	describe("versions", () => {
		it("restores an earlier version by adding a new one", async () => {
			const file = await upload(member, "root", "a.txt", TXT("first draft"))
			await t
				.http(member)
				.post(`/library/files/${json(file).id}/versions`)
				.attach("file", TXT("second"), "a.txt")
			await textIndexed(json(file).id)

			const res = await t.http(admin).post(`/library/files/${json(file).id}/restore-version/1`)
			expect(res.body).toMatchObject({ version: 3, versionCount: 3 })
			const detail = await t.http(member).get(`/library/files/${json(file).id}`)
			expect(json(detail).versions[0]).toMatchObject({ version: 3, restoredFromVersion: 1 })
			// The restored version keeps the earlier version's text for search.
			expect((await t.http(member).get("/library/search?q=draft")).body).toHaveLength(1)
		})
	})

	describe("text", () => {
		it("serves a file's extracted text in pages, to those who can see it", async () => {
			const long = "a".repeat(50_000) + "the end"
			const up = await upload(member, "root", "long.txt", TXT(long))
			const fileId = json(up).id
			await textIndexed(fileId)

			const first = await t.http(member).get(`/library/files/${fileId}/text`)
			expect(first.status).toBe(200)
			expect(first.body).toMatchObject({
				fileId,
				name: "long.txt",
				version: 1,
				offset: 0,
				totalLength: long.length,
				truncated: true,
			})
			expect((first.body as { text: string }).text).toHaveLength(50_000)
			const next = await t.http(member).get(`/library/files/${fileId}/text?offset=50000`)
			expect(next.body).toMatchObject({ text: "the end", truncated: false })
			expect((await t.http(member).get(`/library/files/${fileId}/text?offset=-1`)).status).toBe(400)

			const secret = await folder("Secret")
			await restrict(secret.id, ["club-admin"])
			const hidden = await upload(member, secret.id, "hidden.txt", TXT("hidden"))
			await textIndexed(json(hidden).id)
			const refused = await t.http(otherMember).get(`/library/files/${json(hidden).id}/text`)
			expect(refused.status).toBe(404)
		})

		it("answers null text for a file with nothing extracted", async () => {
			const up = await upload(member, "root", "logo.png", PNG)
			const res = await t.http(member).get(`/library/files/${json(up).id}/text`)
			expect(res.body).toMatchObject({ text: null, totalLength: 0, truncated: false })
		})
	})

	describe("review fixes", () => {
		it("keeps a file's extension when renaming, so new versions still match", async () => {
			const pdf = await upload(member, "root", "Budget.pdf", PDF("v1"))
			const id = json(pdf).id

			const noExt = await t.http(admin).patch(`/library/files/${id}`).send({ name: "Budget" })
			expect(noExt.status).toBe(400)
			expect(json(noExt).message).toMatch(/Keep the .pdf extension/)
			expect(
				(await t.http(admin).patch(`/library/files/${id}`).send({ name: "Budget 2026.PDF" }))
					.status,
			).toBe(200)

			const v2 = await t
				.http(member)
				.post(`/library/files/${id}/versions`)
				.attach("file", PDF("v2"), "b.pdf")
			expect(v2.status).toBe(201)
		})

		it("finds visible matches even when hidden matches outnumber the result limit", async () => {
			const exec = await folder("Executive")
			await restrict(exec.id, [])
			// Images match by name only, so these skip text extraction (a worker thread per file).
			for (let i = 0; i < 51; i++) {
				expect((await upload(admin, exec.id, `Budget hidden ${i}.png`, PNG)).status).toBe(201)
			}
			const visible = await upload(member, "root", "Budget visible.txt", TXT("x"))

			const res = await t.http(member).get("/library/search?q=Budget")
			expect(list(res).map((r) => r.file.id)).toEqual([json(visible).id])
		})

		it("restores a folder's batch only through the folder itself", async () => {
			const minutes = await folder("Minutes")
			const file = await upload(member, minutes.id, "June.txt", TXT("june"))
			await t.http(admin).delete(`/library/folders/${minutes.id}`)

			const viaFile = await t
				.http(admin)
				.post(`/library/trash/file/${json(file).id}/restore`)
				.send({})
			expect(viaFile.status).toBe(400)
			expect(json(viaFile).message).toMatch(/Restore that folder instead/)
			expect((await t.http(member).get("/library/folders")).body).toMatchObject({ folders: [] })
			expect((await t.http(member).get(`/library/files/${json(file).id}`)).status).toBe(404)
		})

		it("lets only one of two simultaneous root uploads take a new name", async () => {
			const [a, b] = await Promise.all([
				upload(member, "root", "Agenda.txt", TXT("a")),
				upload(otherMember, "root", "agenda.TXT", TXT("b")),
			])
			expect([a.status, b.status].sort()).toEqual([201, 409])
			expect((await testDb().select().from(libraryFile)).length).toBe(1)
		})

		it("refuses a second root folder with the same name at the database too", async () => {
			const [a, b] = await Promise.all([
				t.http(admin).post("/library/folders").send({ name: "Budgets", parentId: null }),
				t.http(admin).post("/library/folders").send({ name: "BUDGETS", parentId: null }),
			])
			expect([a.status, b.status].sort()).toEqual([201, 409])
		})

		it("gives a restored version its text even when extraction was still pending", async () => {
			const file = await upload(member, "root", "Draft.txt", TXT("original irrigation plan"))
			const id = json(file).id
			await t
				.http(member)
				.post(`/library/files/${id}/versions`)
				.attach("file", TXT("rewrite"), "d.txt")
			// No wait: version 1's text is usually still queued here.
			expect((await t.http(admin).post(`/library/files/${id}/restore-version/1`)).status).toBe(201)
			await t.app.get(LibraryService).textIndexingIdle()

			const res = await t.http(member).get("/library/search?q=irrigation")
			expect(list(res).map((r) => r.file.id)).toEqual([id])
		})

		it("keeps both copies of a 255-character name within the limit", async () => {
			const long = `${"m".repeat(251)}.txt`
			expect((await upload(member, "root", long, TXT("one"))).status).toBe(201)
			const both = await upload(member, "root", long, TXT("two"), "keep-both")
			expect(both.status).toBe(201)
			expect(json(both).name).toBe(`${"m".repeat(247)} (2).txt`)
		})
	})

	describe("bulk changes", () => {
		const ids = (...responses: { body: unknown }[]) => responses.map((r) => json(r).id)
		const fileRow = async (id: number) =>
			(await testDb().select().from(libraryFile).where(eq(libraryFile.id, id)))[0]
		const tagNames = async (id: number) =>
			(json(await t.http(admin).get(`/library/files/${id}`)).tags ?? []).map((tag) => tag.name)

		it("moves files into a folder, skipping those already there, with an audit entry each", async () => {
			const reports = await folder("Reports")
			const a = await upload(member, "root", "a.txt", TXT("a"))
			const b = await upload(member, "root", "b.txt", TXT("b"))
			const c = await upload(member, reports.id, "c.txt", TXT("c"))

			const res = await t
				.http(admin)
				.post("/library/files/bulk-move")
				.send({ fileIds: ids(a, b, c), folderId: reports.id })

			expect(res.status).toBe(200)
			expect(res.body).toMatchObject({ dryRun: false, count: 2 })
			const listed = json(await t.http(admin).get(`/library/folders/${reports.id}`)).files
			expect(listed.map((f) => f.id).sort()).toEqual(ids(a, b, c).sort())
			const moves = (await audits()).filter((e) => e.operation === "library.file.move")
			expect(moves.map((e) => e.entityId).sort()).toEqual(ids(a, b).sort())
		})

		it("moves nothing when any name is taken in the target, or two moving files share a name", async () => {
			const reports = await folder("Reports")
			const other = await folder("Other")
			await upload(member, reports.id, "taken.txt", TXT("x"))
			const free = await upload(member, "root", "free.txt", TXT("a"))
			const taken = await upload(member, "root", "TAKEN.txt", TXT("b"))

			const clash = await t
				.http(admin)
				.post("/library/files/bulk-move")
				.send({ fileIds: ids(free, taken), folderId: reports.id })
			expect(clash.status).toBe(409)
			expect(json(clash).message).toMatch(/TAKEN\.txt.*Nothing was moved/)
			expect((await fileRow(json(free).id)).folderId).toBeNull()

			const twin = await upload(member, other.id, "free.txt", TXT("c"))
			const twins = await t
				.http(admin)
				.post("/library/files/bulk-move")
				.send({ fileIds: ids(free, twin), folderId: reports.id })
			expect(twins.status).toBe(409)
			expect((await fileRow(json(twin).id)).folderId).toBe(other.id)
		})

		it("changes nothing when any file is missing or hidden", async () => {
			const secret = await folder("Secret")
			const hidden = await upload(admin, secret.id, "hidden.txt", TXT("h"))
			await restrict(secret.id, [])
			const mine = await upload(member, "root", "mine.txt", TXT("m"))

			const res = await t
				.http(member)
				.post("/library/files/bulk-tags")
				.send({ fileIds: ids(mine, hidden), add: ["x"] })
			expect(res.status).toBe(404)
			expect(await tagNames(json(mine).id)).toEqual([])

			const gone = await t
				.http(admin)
				.post("/library/files/bulk-delete")
				.send({ fileIds: [json(mine).id, 999999] })
			expect(gone.status).toBe(404)
			expect((await fileRow(json(mine).id)).deletedAt).toBeNull()
		})

		it("trashes files as separate Trash entries, each restored on its own", async () => {
			const a = await upload(member, "root", "a.txt", TXT("a"))
			const b = await upload(member, "root", "b.txt", TXT("b"))

			const res = await t
				.http(admin)
				.post("/library/files/bulk-delete")
				.send({ fileIds: ids(a, b) })
			expect(res.body).toMatchObject({ dryRun: false, count: 2 })
			const trash = (await t.http(admin).get("/library/trash")).body as LibraryTrashItem[]
			expect(trash.map((item) => item.name).sort()).toEqual(["a.txt", "b.txt"])

			const restored = await t
				.http(admin)
				.post(`/library/trash/file/${json(a).id}/restore`)
				.send({})
			expect(restored.status).toBe(204)
			expect((await fileRow(json(a).id)).deletedAt).toBeNull()
			expect((await fileRow(json(b).id)).deletedAt).not.toBeNull()
		})

		it("adds and removes tags, keeping each file's other tags, for any board member", async () => {
			const a = await upload(member, "root", "a.txt", TXT("a"))
			const b = await upload(member, "root", "b.txt", TXT("b"))
			await t
				.http(member)
				.put(`/library/files/${json(a).id}/tags`)
				.send({ names: ["minutes", "draft"] })

			const res = await t
				.http(member)
				.post("/library/files/bulk-tags")
				.send({ fileIds: ids(a, b), add: ["2026", "Minutes"], remove: ["DRAFT"] })

			expect(res.status).toBe(200)
			expect(res.body).toMatchObject({ dryRun: false, count: 2 })
			expect((await tagNames(json(a).id)).sort()).toEqual(["2026", "minutes"])
			// An existing tag keeps its spelling.
			expect((await tagNames(json(b).id)).sort()).toEqual(["2026", "minutes"])

			const again = await t
				.http(member)
				.post("/library/files/bulk-tags")
				.send({ fileIds: ids(a), add: ["2026"] })
			expect(again.body).toMatchObject({ dryRun: false, count: 0 })
		})

		it("previews each change in a dry run, running every check but changing nothing", async () => {
			const reports = await folder("Reports")
			const a = await upload(member, "root", "a.txt", TXT("a"))
			const b = await upload(member, "root", "b.txt", TXT("b"))
			await t
				.http(member)
				.put(`/library/files/${json(a).id}/tags`)
				.send({ names: ["minutes"] })
			const before = (await audits()).length

			const move = await t
				.http(admin)
				.post("/library/files/bulk-move")
				.send({ fileIds: ids(a, b), folderId: reports.id, dryRun: true })
			expect(move.body).toEqual({
				dryRun: true,
				count: 2,
				changes: [
					{
						fileId: json(a).id,
						name: "a.txt",
						before: { folderId: null },
						after: { folderId: reports.id },
					},
					{
						fileId: json(b).id,
						name: "b.txt",
						before: { folderId: null },
						after: { folderId: reports.id },
					},
				],
			})

			const tags = await t
				.http(member)
				.post("/library/files/bulk-tags")
				.send({ fileIds: ids(a, b), add: ["MINUTES", "new"], dryRun: true })
			expect(tags.body).toMatchObject({
				dryRun: true,
				count: 2,
				changes: [
					{ before: { tags: ["minutes"] }, after: { tags: ["minutes", "new"] } },
					{ before: { tags: [] }, after: { tags: ["minutes", "new"] } },
				],
			})

			const del = await t
				.http(admin)
				.post("/library/files/bulk-delete")
				.send({ fileIds: ids(a), dryRun: true })
			expect(del.body).toMatchObject({
				dryRun: true,
				changes: [{ before: { inTrash: false }, after: { inTrash: true } }],
			})

			expect((await fileRow(json(a).id)).folderId).toBeNull()
			expect((await fileRow(json(a).id)).deletedAt).toBeNull()
			expect(await tagNames(json(b).id)).toEqual([])
			expect(list(await t.http(admin).get("/library/tags")).map((tag) => tag.name)).toEqual([
				"minutes",
			])
			expect((await audits()).length).toBe(before)

			await upload(member, reports.id, "a.txt", TXT("clash"))
			const clash = await t
				.http(admin)
				.post("/library/files/bulk-move")
				.send({ fileIds: ids(a), folderId: reports.id, dryRun: true })
			expect(clash.status).toBe(409)
		})

		it("keeps both requests' tags when two bulk tag requests overlap", async () => {
			const a = await upload(member, "root", "a.txt", TXT("a"))

			const [first, second] = await Promise.all([
				t
					.http(member)
					.post("/library/files/bulk-tags")
					.send({ fileIds: ids(a), add: ["first"] }),
				t
					.http(otherMember)
					.post("/library/files/bulk-tags")
					.send({ fileIds: ids(a), add: ["second"] }),
			])

			expect([first.status, second.status]).toEqual([200, 200])
			expect((await tagNames(json(a).id)).sort()).toEqual(["first", "second"])
		})

		it("refuses bad requests and keeps move and delete for document admins", async () => {
			const a = await upload(member, "root", "a.txt", TXT("a"))
			const bad = [
				t.http(admin).post("/library/files/bulk-delete").send({ fileIds: [] }),
				t
					.http(admin)
					.post("/library/files/bulk-delete")
					.send({ fileIds: Array.from({ length: 501 }, (_, i) => i + 1) }),
				t
					.http(admin)
					.post("/library/files/bulk-move")
					.send({ fileIds: ids(a) }),
				t
					.http(member)
					.post("/library/files/bulk-tags")
					.send({ fileIds: ids(a) }),
				t
					.http(member)
					.post("/library/files/bulk-tags")
					.send({ fileIds: ids(a), add: ["x"], remove: ["X"] }),
			]
			for (const res of await Promise.all(bad)) expect(res.status).toBe(400)

			const forbidden = [
				t
					.http(member)
					.post("/library/files/bulk-move")
					.send({ fileIds: ids(a), folderId: null }),
				t
					.http(member)
					.post("/library/files/bulk-delete")
					.send({ fileIds: ids(a) }),
			]
			for (const res of await Promise.all(forbidden)) expect(res.status).toBe(403)
		})
	})

	describe("limits", () => {
		it("refuses a file over 50 MB", async () => {
			const big = Buffer.alloc(51 * 1024 * 1024, 0x41)
			const res = await upload(member, "root", "big.txt", big)
			expect(res.status).toBe(413)
			expect(t.storage.put).not.toHaveBeenCalled()
		})

		it("refuses disallowed types and contents that don't match their type", async () => {
			expect((await upload(member, "root", "logo.svg", Buffer.from("<svg/>"))).status).toBe(400)
			const disguised = await upload(member, "root", "photo.png", Buffer.from("<html>hi</html>"))
			expect(disguised.status).toBe(400)
			expect(json(disguised).message).toMatch(/not a valid .png/)
			expect((await upload(member, "root", "photo.png", PNG)).status).toBe(201)
			expect(t.storage.put).toHaveBeenCalledTimes(1)
		})
	})
})
