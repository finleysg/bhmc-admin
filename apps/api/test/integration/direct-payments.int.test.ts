import { eq } from "drizzle-orm"

import type { EventDirectPayments, FinanceReport } from "@repo/domain/types"

import { adminAuditEntry, registrationFee } from "../../src/database"
import { CloseoutRepository } from "../../src/closeout/closeout.repository"
import { createTestApp, TestApp } from "./support/app"
import { closeTestDb, resetDb, testDb } from "./support/db"
import { createEvent, createUser, TestUser } from "./support/factories"

describe("direct payments", () => {
	let t: TestApp
	let admin: TestUser
	let eventId: number

	beforeAll(async () => {
		t = await createTestApp()
	})

	afterAll(async () => {
		await t.close()
		await closeTestDb()
	})

	beforeEach(async () => {
		await resetDb()
		admin = await createUser({ roles: ["event-admin"] })
		eventId = (await createEvent()).id
	})

	const record = (body: object, user = admin) =>
		t
			.http(user)
			.post(`/events/${eventId}/direct-payments`)
			.send({ method: "Cash", paidBy: "Pat Lee", ...body })
	const lineInReport = async (label = "Cash") => {
		const res = await t.http(admin).get(`/reports/events/${eventId}/finance`).expect(200)
		const section = (res.body as FinanceReport).sections.find((s) => s.title === "How it was paid")!
		return section.lines.find((l) => l.label === label)!
	}

	it("records money that the finance report counts and the skins check mentions, changing no registration", async () => {
		const res = await record({
			amount: 880.5,
			note: "Envelope from the starter",
		}).expect(201)

		const body = res.body as EventDirectPayments
		expect(body.total).toBe(880.5)
		expect(body.entries).toEqual([
			expect.objectContaining({
				amount: 880.5,
				paidBy: "Pat Lee",
				recordedBy: `${admin.firstName} ${admin.lastName}`,
				voided: null,
			}),
		])
		const line = await lineInReport()
		expect(line.amount).toBe(880.5)
		expect(line.entries?.[0]?.description).toContain("Envelope from the starter")
		const snapshot = await t.app.get(CloseoutRepository).loadSnapshot(eventId)
		expect(snapshot.skins).toMatchObject({ collected: 0, direct: 880.5 })
		expect(await testDb().select().from(registrationFee)).toEqual([])
	})

	it("reports a Venmo apart from cash", async () => {
		await record({ method: "Venmo", amount: 40, note: "Sent to a board member" }).expect(201)
		expect((await lineInReport()).amount).toBe(0)
		expect((await lineInReport("Other (check, Venmo, ...)")).amount).toBe(40)
		await record({ method: "Bitcoin", amount: 40, note: "Not a method" }).expect(400)
	})

	it("voids an entry with a reason: kept on the list, counted nowhere", async () => {
		const created = (await record({ amount: 20, note: "Late entry" }).expect(201))
			.body as EventDirectPayments
		const url = `/events/${eventId}/direct-payments/${created.entries[0].id}/void`
		await t.http(admin).post(url).send({}).expect(400)

		const res = await t.http(admin).post(url).send({ reason: "Already on check-in" }).expect(201)
		const body = res.body as EventDirectPayments
		expect(body.total).toBe(0)
		expect(body.entries[0]).toMatchObject({
			voided: { reason: "Already on check-in" },
		})
		expect((await lineInReport()).amount).toBe(0)
		await t.http(admin).post(url).send({ reason: "Once more" }).expect(409)

		const operations = (
			await testDb().select().from(adminAuditEntry).where(eq(adminAuditEntry.eventId, eventId))
		).map((a) => a.operation)
		expect(operations).toEqual(["direct-payment.record", "direct-payment.void"])
	})

	it("refuses bad entries, another event's payment, and anyone but Event Admins", async () => {
		const note = "A good note"
		await record({ amount: 0, note }).expect(400)
		await record({ amount: 10.005, note }).expect(400)
		await record({ amount: 10, note: "x" }).expect(400)
		await record({ amount: 10, note, paidBy: " " }).expect(400)
		const other = await createEvent()

		const created = (await record({ amount: 10, note }).expect(201)).body as EventDirectPayments
		await t
			.http(admin)
			.post(`/events/${other.id}/direct-payments/${created.entries[0].id}/void`)
			.send({ reason: "Wrong event" })
			.expect(404)
		await record({ amount: 10, note }, await createUser({ roles: ["starter", "payouts"] })).expect(
			403,
		)
	})
})
