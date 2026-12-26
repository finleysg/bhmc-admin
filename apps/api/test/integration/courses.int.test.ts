import { asc } from "drizzle-orm"

import { adminAuditEntry, course, tee } from "../../src/database"
import { createTestApp, TestApp } from "./support/app"
import { closeTestDb, resetDb, testDb } from "./support/db"
import { createEvent, createUser, TestUser } from "./support/factories"

describe("/course-records", () => {
	let t: TestApp
	let eventAdmin: TestUser

	beforeAll(async () => {
		t = await createTestApp()
	})

	beforeEach(async () => {
		await resetDb()
		eventAdmin = await createUser({ roles: ["event-admin"] })
	})

	afterAll(async () => {
		await t.close()
		await closeTestDb()
	})

	const operations = async () =>
		(await testDb().select().from(adminAuditEntry).orderBy(asc(adminAuditEntry.id))).map((e) => [
			e.operation,
			e.changes,
		])

	it("adds a course and finds it by name", async () => {
		await createEvent()

		const created = await t
			.http(eventAdmin)
			.post("/course-records")
			.send({ name: " Executive ", numberOfHoles: 9 })
		const found = await t.http(eventAdmin).get("/course-records?q=exec")

		expect(created.status).toBe(201)
		expect(created.body).toMatchObject({
			name: "Executive",
			numberOfHoles: 9,
			color: null,
			tees: [],
		})
		expect(found.body).toMatchObject({ total: 1, items: [{ name: "Executive" }] })
	})

	it("renames a course and sets its and its tees' colors, auditing what changed", async () => {
		const { courseId } = await createEvent()
		await testDb().insert(tee).values({ courseId, name: "White", ggId: "77", color: "#FFFFFF" })
		const before = await t.http(eventAdmin).get(`/course-records/${courseId}`)
		const club = (before.body as { tees: { id: number; name: string }[] }).tees.find(
			(x) => x.name === "Club",
		)!

		const changed = await t
			.http(eventAdmin)
			.patch(`/course-records/${courseId}`)
			.send({ name: "East", color: "#16A34A", tees: [{ id: club.id, color: "#000000" }] })

		expect(changed.body).toMatchObject({
			name: "East",
			color: "#16A34A",
			tees: [
				{ name: "Club", color: "#000000" },
				{ name: "White", color: "#FFFFFF" },
			],
		})
		const [[operation, changes]] = await operations()
		expect(operation).toBe("course.update")
		expect(changes).toMatchObject({
			color: { before: null, after: "#16A34A" },
			"Club tee": { before: null, after: "#000000" },
		})
		expect(changes).not.toHaveProperty("White tee")
	})

	it("clears a color", async () => {
		const { courseId } = await createEvent()
		await testDb().update(course).set({ color: "#16A34A" })

		const res = await t.http(eventAdmin).patch(`/course-records/${courseId}`).send({ color: null })

		expect(res.body).toMatchObject({ color: null })
	})

	it("refuses a taken name, a bad color, and another course's tee", async () => {
		const first = await createEvent()
		const second = await createEvent()
		const [firstCourse] = await testDb().select().from(course).orderBy(asc(course.id))
		const otherTee = (await testDb().select().from(tee)).find((x) => x.courseId === first.courseId)!
		const patch = (body: object) =>
			t.http(eventAdmin).patch(`/course-records/${second.courseId}`).send(body)

		expect((await patch({ name: firstCourse.name })).status).toBe(409)
		expect(
			(
				await t
					.http(eventAdmin)
					.post("/course-records")
					.send({ name: firstCourse.name, numberOfHoles: 9 })
			).status,
		).toBe(409)
		expect((await patch({ color: "green" })).status).toBe(400)
		expect((await patch({ tees: [{ id: otherTee.id, color: null }] })).status).toBe(400)
		expect(await operations()).toEqual([])
	})

	it("is for Event Admins only", async () => {
		const clubAdmin = await createUser({ roles: ["club-admin"] })

		expect((await t.http(clubAdmin).get("/course-records")).status).toBe(403)
	})
})
