import { eq } from "drizzle-orm"
import type Stripe from "stripe"

import { EventTypeChoices, RegistrationStatusChoices } from "@repo/domain/types"

import { payment, player, registration, registrationSlot } from "../../src/database"
import { StripeWebhookService } from "../../src/stripe"
import { createTestApp, TestApp } from "./support/app"
import { closeTestDb, resetDb, testDb } from "./support/db"
import { createEvent, createUser } from "./support/factories"

/** A MySQL datetime some hours from now. */
const inHours = (hours: number) =>
	new Date(Date.now() + hours * 3_600_000).toISOString().slice(0, 19).replace("T", " ")

describe("season registration with a required birth date", () => {
	let t: TestApp

	beforeAll(async () => {
		t = await createTestApp()
	})

	beforeEach(async () => {
		await resetDb()
	})

	afterAll(async () => {
		await t.close()
		await closeTestDb()
	})

	it("stops a member until their profile has a valid birth date", async () => {
		const admin = await createUser({ roles: ["club-admin"] })
		const member = await createUser()
		const season = await createEvent({
			eventType: EventTypeChoices.SEASON_REGISTRATION,
			canChoose: 0,
			signupStart: inHours(-1),
			signupEnd: inHours(24),
			maximumSignupGroupSize: 1,
		})
		await t.http(admin).put("/settings/require_birth_date").send({ value: true }).expect(200)
		const signUp = (user = member) =>
			t.http(user).post("/registration").send({ eventId: season.id, slotIds: [] })

		const stopped = await signUp()
		expect(stopped.status).toBe(400)
		expect(stopped.body).toMatchObject({ code: "birth_date_required" })
		expect(await testDb().select().from(registration)).toEqual([])

		await t
			.http(member)
			.put("/member/player")
			.send({
				first_name: member.firstName,
				last_name: member.lastName,
				email: member.email,
				birth_date: "1965-04-12",
			})
			.expect(200)
		// The test app takes the user as given; the real guard reads the birth date on each request.
		await t.http(admin).put("/settings/minimum_season_age").send({ value: 100 }).expect(200)
		const tooYoung = await signUp({ ...member, birthDate: "1965-04-12" })
		expect(tooYoung.status).toBe(403)
		expect(tooYoung.body).toMatchObject({ code: "minimum_age_required" })
		await t.http(admin).put("/settings/minimum_season_age").send({ value: 18 }).expect(200)
		expect((await signUp({ ...member, birthDate: "1965-04-12" })).status).toBe(201)
	})

	it("lets an admin add a member below the minimum age, who then pays the requested amount", async () => {
		const clubAdmin = await createUser({ roles: ["club-admin"] })
		const eventAdmin = await createUser({ roles: ["event-admin"] })
		const member = { ...(await createUser()), birthDate: "2009-04-02" }
		await testDb()
			.update(player)
			.set({ birthDate: member.birthDate })
			.where(eq(player.id, member.playerId))
		const season = await createEvent({
			eventType: EventTypeChoices.SEASON_REGISTRATION,
			canChoose: 0,
			signupStart: inHours(-1),
			signupEnd: inHours(24),
			maximumSignupGroupSize: 1,
		})
		await t.http(clubAdmin).put("/settings/require_birth_date").send({ value: true }).expect(200)
		const signUp = () =>
			t.http(member).post("/registration").send({ eventId: season.id, slotIds: [] })
		expect((await signUp()).body).toMatchObject({ code: "minimum_age_required" })

		const added = await t
			.http(eventAdmin)
			.post(`/events/${season.id}/players`)
			.send({ players: [{ playerId: member.playerId, feeIds: [] }], collectPayment: true })
		expect(added.status).toBe(201)
		const { registrationId, paymentId } = added.body as {
			registrationId: number
			paymentId: number
		}
		// Trying to sign up again is still refused, and leaves the admin's registration alone.
		expect((await signUp()).status).toBe(403)

		await t.http(member).get(`/payments/${paymentId}/admin-payment/${registrationId}`).expect(200)
		const intent = { id: "pi_season", client_secret: "secret", metadata: {} }
		t.stripe.createPaymentIntent.mockResolvedValue(intent)
		await t
			.http(member)
			.post(`/payments/${paymentId}/payment-intent`)
			.send({ eventId: season.id, registrationId })
			.expect(201)
		await t.app.get(StripeWebhookService, { strict: false }).handlePaymentIntentSucceeded({
			...intent,
			metadata: { registrationId: String(registrationId) },
		} as unknown as Stripe.PaymentIntent)

		const slots = await testDb()
			.select()
			.from(registrationSlot)
			.where(eq(registrationSlot.registrationId, registrationId))
		expect(slots).toEqual([
			expect.objectContaining({
				playerId: member.playerId,
				status: RegistrationStatusChoices.RESERVED,
			}),
		])
		const [paid] = await testDb().select().from(payment).where(eq(payment.id, paymentId))
		expect(paid).toMatchObject({ confirmed: 1 })
	})
})
