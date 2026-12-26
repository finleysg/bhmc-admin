import { eq } from "drizzle-orm"
import sharp from "sharp"

import { adminAuditEntry, contentTag, photo, photoTag, player } from "../../src/database"
import { PhotoBackfill } from "../../src/photos/photo-backfill"

import { createTestApp, TestApp } from "./support/app"
import { closeTestDb, resetDb, testDb } from "./support/db"
import { createEvent, createUser, TestUser } from "./support/factories"

let JPEG: Buffer

beforeAll(async () => {
	JPEG = await sharp({
		create: { width: 4, height: 4, channels: 3, background: { r: 0, g: 128, b: 0 } },
	})
		.jpeg()
		.toBuffer()
})

describe("/photos and /tags", () => {
	let t: TestApp
	let clubAdmin: TestUser

	beforeAll(async () => {
		t = await createTestApp()
	})

	beforeEach(async () => {
		await resetDb()
		jest.clearAllMocks()
		clubAdmin = await createUser({ roles: ["club-admin"] })
	})

	afterAll(async () => {
		await t.close()
		await closeTestDb()
	})

	function upload(user: TestUser, fields: Record<string, string>, url = "/photos") {
		const req = t.http(user).post(url)
		for (const [k, v] of Object.entries(fields)) void req.field(k, v)
		return req.attach("raw_image", JPEG, { filename: "photo.jpg", contentType: "image/jpeg" })
	}

	it("uploads a club photo with its tags, creating new tags", async () => {
		await testDb().insert(contentTag).values({ name: "Dam Cup" })

		const res = await upload(clubAdmin, {
			year: "2027",
			caption: "Champions",
			tags: "Dam Cup|2027",
		})

		expect(res.status).toBe(201)
		expect(t.media.put).toHaveBeenCalledWith(
			"photos",
			2027,
			"photo.jpg",
			expect.any(Buffer),
			"image/jpeg",
		)
		expect(res.body).toMatchObject({
			year: 2027,
			caption: "Champions",
			imageUrl: "https://media.test/photos/2027/photo.jpg",
			mobileUrl: "https://media.test/photos/renditions/2027/photo.jpg/mobile.jpg",
			webUrl: "https://media.test/photos/renditions/2027/photo.jpg/web.jpg",
			playerId: null,
		})
		expect(t.media.putAt.mock.calls).toEqual([
			["photos/renditions/2027/photo.jpg/mobile.jpg", expect.any(Buffer), "image/jpeg"],
			["photos/renditions/2027/photo.jpg/web.jpg", expect.any(Buffer), "image/jpeg"],
		])
		expect((res.body as { tags: { tag: string }[] }).tags.map((x) => x.tag)).toEqual([
			"2027",
			"Dam Cup",
		])
		expect(await testDb().select().from(contentTag)).toHaveLength(2)
		const [entry] = await testDb().select().from(adminAuditEntry)
		expect(entry).toMatchObject({ operation: "photo.create", entityType: "photo" })
	})

	it("refuses a damaged image labeled as a JPEG", async () => {
		const res = await t
			.http(clubAdmin)
			.post("/photos")
			.field("year", "2027")
			.attach("raw_image", JPEG.subarray(0, 20), { filename: "x.jpg", contentType: "image/jpeg" })

		expect(res.status).toBe(400)
		expect(t.media.put).not.toHaveBeenCalled()
		expect(await testDb().select().from(photo)).toEqual([])
	})

	it("stores an image under the type its bytes show, not the label it came with", async () => {
		const res = await t
			.http(clubAdmin)
			.post("/photos")
			.field("year", "2027")
			.attach("raw_image", JPEG, { filename: "x.png", contentType: "image/png" })

		expect(res.status).toBe(201)
		expect(t.media.put).toHaveBeenCalledWith(
			"photos",
			2027,
			"x.png",
			expect.any(Buffer),
			"image/jpeg",
		)
	})

	it("refuses a file that is not an image", async () => {
		const res = await t
			.http(clubAdmin)
			.post("/photos")
			.field("year", "2027")
			.attach("raw_image", Buffer.from("x"), { filename: "x.pdf", contentType: "application/pdf" })

		expect(res.status).toBe(400)
		expect(t.media.put).not.toHaveBeenCalled()
	})

	it("updates a photo's caption and tags", async () => {
		const created = await upload(clubAdmin, { year: "2027", caption: "Old", tags: "A" })
		const id = (created.body as { id: number }).id

		const res = await t
			.http(clubAdmin)
			.patch(`/photos/${id}`)
			.send({ caption: "New", tags: ["B"] })

		expect(res.status).toBe(200)
		expect(res.body).toMatchObject({
			caption: "New",
			tags: [expect.objectContaining({ tag: "B" })],
		})
		const [, entry] = await testDb().select().from(adminAuditEntry)
		expect(entry.changes).toEqual({
			caption: { before: "Old", after: "New" },
			tags: { before: ["A"], after: ["B"] },
		})
	})

	it("deletes a photo with its tag links", async () => {
		const created = await upload(clubAdmin, { year: "2027", tags: "A" })
		const id = (created.body as { id: number }).id

		const res = await t.http(clubAdmin).delete(`/photos/${id}`)

		expect(res.status).toBe(204)
		expect(await testDb().select().from(photo)).toEqual([])
		expect(await testDb().select().from(photoTag)).toEqual([])
	})

	it("lets a member upload only their own profile picture", async () => {
		const member = await createUser()
		const other = await createUser()

		const res = await upload(
			member,
			{ player_id: String(other.playerId), year: "2027" },
			"/photos/profile",
		)

		expect(res.status).toBe(201)
		expect(t.media.put).toHaveBeenCalledWith(
			"photos",
			0,
			"photo.jpg",
			expect.any(Buffer),
			"image/jpeg",
		)
		const id = (res.body as { id: number }).id
		const [mine] = await testDb().select().from(player).where(eq(player.id, member.playerId))
		const [theirs] = await testDb().select().from(player).where(eq(player.id, other.playerId))
		expect(mine.profilePictureId).toBe(id)
		expect(theirs.profilePictureId).toBeNull()
		expect(res.body).toMatchObject({ playerId: member.playerId, year: 0 })
		const [entry] = await testDb().select().from(adminAuditEntry)
		expect(entry).toMatchObject({
			operation: "player.profile-picture",
			entityId: member.playerId,
			changes: { profilePictureId: { before: null, after: id } },
		})
	})

	it("refuses to delete a profile picture", async () => {
		const member = await createUser()
		const res = await upload(member, {}, "/photos/profile")

		const del = await t.http(clubAdmin).delete(`/photos/${(res.body as { id: number }).id}`)

		expect(del.status).toBe(409)
	})

	it("keeps club photos for Club Admins", async () => {
		const member = await createUser()
		const eventAdmin = await createUser({ roles: ["event-admin"] })

		expect((await upload(member, { year: "2027" })).status).toBe(403)
		expect((await t.http(eventAdmin).get("/photos")).status).toBe(403)
	})

	describe("backfill of older photos", () => {
		const addPhoto = (rawImage: string) =>
			testDb().insert(photo).values({
				year: 2019,
				caption: null,
				rawImage,
				playerId: null,
				createdBy: "Django",
				lastUpdate: "2019-06-01 12:00:00",
			})

		beforeEach(async () => {
			await addPhoto("photos/2019/done.jpg")
			await addPhoto("photos/2019/gone.jpg")
			await addPhoto("photos/2019/half.jpg")
			await addPhoto("photos/2019/new.jpg")
			await addPhoto("photos/2019/new.jpg")
			const stored = [
				"photos/renditions/2019/done.jpg/mobile.jpg",
				"photos/renditions/2019/done.jpg/web.jpg",
				"photos/renditions/2019/half.jpg/mobile.jpg",
			]
			t.media.exists.mockImplementation((key: string) => Promise.resolve(stored.includes(key)))
			t.media.read.mockImplementation((key: string) =>
				key === "photos/2019/gone.jpg"
					? Promise.reject(new Error("The specified key does not exist."))
					: Promise.resolve(JPEG),
			)
		})

		it("makes only the sizes that are missing, and carries on past a photo it can't read", async () => {
			const report = await t.app.get(PhotoBackfill).run({})

			expect(report).toEqual({
				made: ["photos/2019/half.jpg", "photos/2019/new.jpg"],
				complete: 1,
				failed: [{ rawImage: "photos/2019/gone.jpg", reason: "The specified key does not exist." }],
			})
			expect(t.media.putAt.mock.calls.map(([key]) => key as string)).toEqual([
				"photos/renditions/2019/half.jpg/web.jpg",
				"photos/renditions/2019/new.jpg/mobile.jpg",
				"photos/renditions/2019/new.jpg/web.jpg",
			])
		})

		it("stores nothing on a dry run", async () => {
			const report = await t.app.get(PhotoBackfill).run({ dryRun: true })

			expect(report.made).toHaveLength(3)
			expect(t.media.putAt).not.toHaveBeenCalled()
		})
	})

	describe("tags", () => {
		it("lists tags with their uses", async () => {
			const [tag] = await testDb().insert(contentTag).values({ name: "Opener" })
			await createEvent({ defaultTagId: tag.insertId })
			await upload(clubAdmin, { year: "2027", tags: "Opener|Other" })
			const eventAdmin = await createUser({ roles: ["event-admin"] })

			const res = await t.http(clubAdmin).get("/tags")
			const one = await t.http(clubAdmin).get(`/tags/${tag.insertId}`)
			const searched = await t.http(clubAdmin).get("/tags?q=oth")
			const choices = await t.http(eventAdmin).get("/tags/choices")

			expect(res.status).toBe(200)
			expect(res.body).toEqual({
				items: [
					{ id: tag.insertId, name: "Opener", photos: 1, documents: 0, events: 1 },
					expect.objectContaining({ name: "Other", photos: 1, events: 0 }),
				],
				total: 2,
				page: 1,
				pageSize: 25,
			})
			expect(one.body).toEqual({
				id: tag.insertId,
				name: "Opener",
				photos: 1,
				documents: 0,
				events: 1,
			})
			expect(searched.body).toMatchObject({ total: 1, items: [{ name: "Other" }] })
			expect(choices.body).toEqual([
				{ id: tag.insertId, name: "Opener" },
				expect.objectContaining({ name: "Other" }),
			])
			expect((await t.http(eventAdmin).get("/tags")).status).toBe(403)
		})

		it("creates and renames a tag, refusing duplicates", async () => {
			const created = await t.http(clubAdmin).post("/tags").send({ name: "Opener" })
			const id = (created.body as { id: number }).id
			await t.http(clubAdmin).post("/tags").send({ name: "Closer" })

			const dup = await t.http(clubAdmin).post("/tags").send({ name: "Opener" })
			const renamed = await t.http(clubAdmin).patch(`/tags/${id}`).send({ name: "Season Opener" })
			const clash = await t.http(clubAdmin).patch(`/tags/${id}`).send({ name: "Closer" })

			expect(created.status).toBe(201)
			expect(dup.status).toBe(409)
			expect(renamed.body).toEqual({ id, name: "Season Opener" })
			expect(clash.status).toBe(409)
			const ops = (await testDb().select().from(adminAuditEntry)).map((e) => e.operation)
			expect(ops).toEqual(["tag.create", "tag.create", "tag.rename"])
		})

		it("deletes only unused tags", async () => {
			const used = await t.http(clubAdmin).post("/tags").send({ name: "Used" })
			const unused = await t.http(clubAdmin).post("/tags").send({ name: "Unused" })
			await upload(clubAdmin, { year: "2027", tags: "Used" })

			expect(
				(await t.http(clubAdmin).delete(`/tags/${(used.body as { id: number }).id}`)).status,
			).toBe(409)
			expect(
				(await t.http(clubAdmin).delete(`/tags/${(unused.body as { id: number }).id}`)).status,
			).toBe(204)
		})

		it("lets only Club Admins change tags", async () => {
			const eventAdmin = await createUser({ roles: ["event-admin"] })

			expect((await t.http(eventAdmin).post("/tags").send({ name: "x" })).status).toBe(403)
		})
	})
})
