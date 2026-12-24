import { eq } from "drizzle-orm"

import type { AlertSubscriptionView, AlertType } from "@repo/domain/types"

import { ALERT_SOURCES, AlertsService, type AlertFinding } from "../../src/alerts"
import { adminAuditEntry, authUser, authUserGroups } from "../../src/database"
import { createTestApp, TestApp } from "./support/app"
import { closeTestDb, resetDb, testDb } from "./support/db"
import { createUser, TestUser } from "./support/factories"

describe("admin alerts", () => {
	let t: TestApp
	let findings: AlertFinding[]

	beforeAll(async () => {
		t = await createTestApp({
			overrides: [[ALERT_SOURCES, [{ name: "Test", findings: () => Promise.resolve(findings) }]]],
		})
	})

	beforeEach(async () => {
		await resetDb()
		findings = []
	})

	afterAll(async () => {
		await t.close()
		await closeTestDb()
	})

	const finding = (alert: AlertType, title = "Fees missing"): AlertFinding => ({
		alert,
		source: "Readiness",
		title,
		detail: "Configure the event's fees before signup opens.",
	})

	const choose = (user: TestUser, ...alerts: string[]) =>
		t.http(user).put("/alerts/subscriptions").send({ alerts })

	const recipients = async () =>
		(await t.app.get(AlertsService).plan(new Date())).map((d) => d.email).sort()

	const chosen = (body: unknown) =>
		(body as AlertSubscriptionView[]).filter((a) => a.subscribed).map((a) => a.alert)

	it("emails no one by default, Event Admins and superusers included", async () => {
		await createUser({ roles: ["event-admin"] })
		await createUser({ superuser: true })
		findings = [finding("registration-readiness")]

		expect(await t.app.get(AlertsService).run(new Date())).toEqual({ sent: 0, failed: 0 })
		expect(t.mail.sendEmail).not.toHaveBeenCalled()
	})

	it("sends each admin only the alerts they opted in to, a superuser in no group included", async () => {
		const superuser = await createUser({ superuser: true })
		const treasurer = await createUser({ roles: ["payouts"] })
		await choose(superuser, "registration-readiness", "cash-not-delivered").expect(200)
		await choose(treasurer, "cash-not-delivered").expect(200)
		findings = [finding("registration-readiness", "A"), finding("cash-not-delivered", "B")]

		const res = await t.http(superuser).get("/alerts/preview").expect(200)

		const digests = res.body as { email: string; findings: { title: string }[] }[]
		expect(
			Object.fromEntries(digests.map((d) => [d.email, d.findings.map((f) => f.title)])),
		).toEqual({ [superuser.email]: ["A", "B"], [treasurer.email]: ["B"] })
	})

	it("stops when an admin opts out, loses their role, or is deactivated", async () => {
		const optsOut = await createUser({ roles: ["event-admin"] })
		const losesRole = await createUser({ roles: ["event-admin"] })
		const deactivated = await createUser({ roles: ["event-admin"] })
		for (const user of [optsOut, losesRole, deactivated]) {
			await choose(user, "play-readiness").expect(200)
		}
		findings = [finding("play-readiness")]
		expect(await recipients()).toHaveLength(3)

		await choose(optsOut).expect(200)
		await testDb().delete(authUserGroups).where(eq(authUserGroups.userId, losesRole.id))
		await testDb().update(authUser).set({ isActive: 0 }).where(eq(authUser.id, deactivated.id))

		expect(await recipients()).toEqual([])
	})

	it("shows and saves an admin's own choices, audited", async () => {
		const starter = await createUser({ roles: ["starter"] })
		const before = await t.http(starter).get("/alerts/subscriptions").expect(200)
		expect(before.body).toHaveLength(5)
		expect(chosen(before.body)).toEqual([])

		const saved = await choose(starter, "cash-not-delivered", "play-readiness").expect(200)
		expect(chosen(saved.body)).toEqual(["play-readiness", "cash-not-delivered"])
		await choose(starter, "play-readiness", "cash-not-delivered").expect(200) // no change

		const entries = await testDb().select().from(adminAuditEntry)
		expect(entries).toEqual([
			expect.objectContaining({
				operation: "alert-subscriptions.update",
				actorId: starter.id,
				entityId: starter.id,
				changes: { alerts: { before: [], after: ["play-readiness", "cash-not-delivered"] } },
			}),
		])
	})

	it("refuses unknown alerts, and anyone without an admin role", async () => {
		const admin = await createUser({ roles: ["club-admin"] })
		await choose(admin, "nope").expect(400)
		await t.http(admin).put("/alerts/subscriptions").send({}).expect(400)

		const member = await createUser()
		await choose(member, "play-readiness").expect(403)
		await t.http(member).get("/alerts/subscriptions").expect(403)
		await t.http(member).get("/alerts/preview").expect(403)
	})
})
