import { eq } from "drizzle-orm"

import { hole, registration, registrationSlot, round, tournament } from "../../src/database"
import { ApiClient } from "../../src/golfgenius/api-client"
import type { GgMember, GgRegistrationData } from "../../src/golfgenius/api-data"
import { createTestApp, TestApp } from "./support/app"
import { closeTestDb, resetDb, testDb } from "./support/db"
import { createEvent, createRegistration, createUser, TestUser } from "./support/factories"

interface Preview {
	planId: string
	add: { slotId: number; name: string }[]
	update: { memberId: string; slotId: number; name: string; changes: string[] }[]
	remove: { memberId: string; name: string }[]
	unchanged: number
}

interface RunRow {
	status: string
	details: string | null
}

/** A stand-in for Golf Genius's event roster that also checks writes never overlap. */
function fakeGolfGenius() {
	const roster = new Map<string, GgMember>()
	let nextId = 1000
	let inFlight = 0
	let maxInFlight = 0

	const write = async <T>(fn: () => T): Promise<T> => {
		inFlight += 1
		maxInFlight = Math.max(maxInFlight, inFlight)
		await new Promise((resolve) => setTimeout(resolve, 5))
		inFlight -= 1
		return fn()
	}

	const toMember = (id: string, data: GgRegistrationData): GgMember => ({
		id,
		name: `${data.first_name} ${data.last_name}`,
		email: data.email,
		first_name: data.first_name,
		last_name: data.last_name,
		event_id: "9001",
		member_card_id: `card-${id}`,
		external_id: String(data.external_id),
		handicap: {
			handicap_network_id: data.handicap_network_id ?? null,
			handicap_index: "10.0",
			nine_hole_handicap_index: "",
		},
		custom_fields: { ...data.custom_fields, "Entry Number": id },
	})

	const client = {
		getEventRoster: jest.fn(() => Promise.resolve([...roster.values()])),
		createMemberRegistration: jest.fn((_event: string, data: GgRegistrationData) =>
			write(() => {
				const id = String(nextId++)
				roster.set(id, toMember(id, data))
				return { member_id: Number(id), member_id_str: id }
			}),
		),
		updateMemberRegistration: jest.fn((_event: string, id: string, data: GgRegistrationData) =>
			write(() => {
				roster.set(id, toMember(id, data))
				return { member_id: Number(id), member_id_str: id }
			}),
		),
		deleteMemberRegistration: jest.fn((_event: string, id: string) =>
			write(() => roster.delete(id)),
		),
	}

	return {
		client,
		roster,
		maxInFlight: () => maxInFlight,
		writes: () =>
			client.createMemberRegistration.mock.calls.length +
			client.updateMemberRegistration.mock.calls.length +
			client.deleteMemberRegistration.mock.calls.length,
		/** A golfer someone added by hand in Golf Genius. */
		addByHand(id: string, name: string) {
			roster.set(id, {
				id,
				name,
				email: null,
				first_name: name.split(" ")[0],
				last_name: name.split(" ")[1],
				event_id: "9001",
				member_card_id: `card-${id}`,
				external_id: null,
				handicap: {
					handicap_network_id: null,
					handicap_index: "12.0",
					nine_hole_handicap_index: "",
				},
				custom_fields: {},
			})
		},
	}
}

describe("Golf Genius roster sync", () => {
	let t: TestApp
	let admin: TestUser
	let gg: ReturnType<typeof fakeGolfGenius>
	const apiClient: Record<string, jest.Mock> = {}

	beforeAll(async () => {
		t = await createTestApp({ overrides: [[ApiClient, apiClient]] })
	})

	beforeEach(async () => {
		await resetDb()
		gg = fakeGolfGenius()
		Object.assign(apiClient, gg.client)
		admin = await createUser({ roles: ["event-admin"] })
	})

	afterAll(async () => {
		await t.close()
		await closeTestDb()
	})

	/** A linked weeknight event with one registration per player, on its course's first hole. */
	async function linkedEventWith(players: TestUser[]) {
		const evt = await createEvent({ ggId: "9001", teeTimeSplits: "9" })
		const [roundRow] = await testDb()
			.insert(round)
			.values({ eventId: evt.id, roundNumber: 1, roundDate: "2027-05-05", ggId: "9002" })
		// What Sync Event leaves behind: the round's tournaments.
		await testDb().insert(tournament).values({
			eventId: evt.id,
			roundId: roundRow.insertId,
			name: "Net LG/LN",
			format: "stroke",
			isNet: 1,
			ggId: "9003",
		})
		const [firstHole] = await testDb().select().from(hole).where(eq(hole.courseId, evt.courseId))
		const slotIds: number[] = []
		for (const p of players) {
			const reg = await createRegistration(evt.id, [p])
			await testDb()
				.update(registration)
				.set({ courseId: evt.courseId })
				.where(eq(registration.id, reg.id))
			await testDb()
				.update(registrationSlot)
				.set({ holeId: firstHole.id })
				.where(eq(registrationSlot.id, reg.slotIds[0]))
			slotIds.push(reg.slotIds[0])
		}
		return { evt, slotIds }
	}

	async function preview(eventId: number): Promise<Preview> {
		const res = await t.http(admin).post(`/golfgenius/events/${eventId}/roster/preview`).expect(201)
		return res.body as Preview
	}

	async function apply(eventId: number, planId: string): Promise<RunRow> {
		const res = await t
			.http(admin)
			.post(`/golfgenius/events/${eventId}/jobs/export-roster`)
			.send({ planId })
			.expect(201)
		const { runId } = res.body as { runId: string }
		for (let i = 0; i < 100; i++) {
			const run = (await t.http(admin).get(`/golfgenius/runs/${runId}`).expect(200)).body as RunRow
			if (run.status !== "running") return run
			await new Promise((resolve) => setTimeout(resolve, 20))
		}
		throw new Error("roster sync never finished")
	}

	async function slotGgIds(slotIds: number[]) {
		const rows = await testDb().select().from(registrationSlot)
		return slotIds.map((id) => rows.find((r) => r.id === id)?.ggId ?? null)
	}

	it("adds every player on the first sync, one write at a time, and records member ids", async () => {
		const players = [await createUser(), await createUser(), await createUser()]
		const { evt, slotIds } = await linkedEventWith(players)

		const plan = await preview(evt.id)
		expect(plan.add).toHaveLength(3)
		expect(plan.remove).toEqual([])

		const run = await apply(evt.id, plan.planId)

		expect(run.status).toBe("complete")
		expect(JSON.parse(run.details!)).toMatchObject({ created: 3, updated: 0, removed: 0 })
		expect(gg.maxInFlight()).toBe(1)
		expect(await slotGgIds(slotIds)).toEqual(["1000", "1001", "1002"])
	})

	it("writes nothing on a rerun when nothing changed", async () => {
		const { evt } = await linkedEventWith([await createUser(), await createUser()])
		await apply(evt.id, (await preview(evt.id)).planId)
		const writesAfterFirst = gg.writes()

		const plan = await preview(evt.id)
		expect(plan).toMatchObject({ add: [], update: [], remove: [], unchanged: 2 })
		const run = await apply(evt.id, plan.planId)

		expect(gg.writes()).toBe(writesAfterFirst)
		expect(JSON.parse(run.details!)).toMatchObject({ created: 0, updated: 0, skipped: 2 })
	})

	it("removes dropped players and hand entries, and clears the dropped slot's member id", async () => {
		const keep = await createUser()
		const drop = await createUser()
		const { evt, slotIds } = await linkedEventWith([keep, drop])
		await apply(evt.id, (await preview(evt.id)).planId)
		gg.addByHand("777", "Hand Entry")

		// Drop: the slot goes back to Available without its player (as the admin drop does).
		await testDb()
			.update(registrationSlot)
			.set({ playerId: null, registrationId: null, status: "A" })
			.where(eq(registrationSlot.id, slotIds[1]))

		const plan = await preview(evt.id)
		expect(plan.remove.map((r) => r.name).sort()).toEqual(
			[`${drop.firstName} ${drop.lastName}`, "Hand Entry"].sort(),
		)
		const run = await apply(evt.id, plan.planId)

		expect(JSON.parse(run.details!)).toMatchObject({ removed: 2 })
		expect([...gg.roster.keys()]).toEqual(["1000"])
		expect(await slotGgIds(slotIds)).toEqual(["1000", null])
	})

	it("updates a player who changed slots instead of removing and re-adding him", async () => {
		const mover = await createUser()
		const { evt, slotIds } = await linkedEventWith([mover])
		await apply(evt.id, (await preview(evt.id)).planId)

		// Move him to a new slot of the same registration.
		const [oldSlot] = await testDb()
			.select()
			.from(registrationSlot)
			.where(eq(registrationSlot.id, slotIds[0]))
		await testDb()
			.update(registrationSlot)
			.set({ playerId: null, status: "A" })
			.where(eq(registrationSlot.id, slotIds[0]))
		const [moved] = await testDb().insert(registrationSlot).values({
			eventId: evt.id,
			registrationId: oldSlot.registrationId,
			playerId: mover.playerId,
			holeId: oldSlot.holeId,
			status: "R",
			startingOrder: 1,
			slot: 0,
		})

		const plan = await preview(evt.id)
		expect(plan.remove).toEqual([])
		expect(plan.add).toEqual([])
		expect(plan.update).toEqual([
			expect.objectContaining({ memberId: "1000", slotId: moved.insertId }),
		])
		await apply(evt.id, plan.planId)

		// The member id moved with him; the old slot no longer claims it.
		expect(await slotGgIds([slotIds[0], moved.insertId])).toEqual([null, "1000"])
	})

	it("refuses to apply without a preview, or when the plan changed since it", async () => {
		const { evt } = await linkedEventWith([await createUser()])
		const plan = await preview(evt.id)

		await t.http(admin).post(`/golfgenius/events/${evt.id}/jobs/export-roster`).expect(400)

		gg.addByHand("777", "Hand Entry")
		await t
			.http(admin)
			.post(`/golfgenius/events/${evt.id}/jobs/export-roster`)
			.send({ planId: plan.planId })
			.expect(409)
		expect(gg.writes()).toBe(0)
	})

	it("changes nothing when the Golf Genius roster can't be read", async () => {
		const { evt } = await linkedEventWith([await createUser()])
		gg.client.getEventRoster.mockRejectedValue(new Error("timeout of 3000ms exceeded"))

		const res = await t.http(admin).post(`/golfgenius/events/${evt.id}/roster/preview`).expect(502)

		expect((res.body as { message: string }).message).toMatch(/nothing was changed/)
		expect(gg.writes()).toBe(0)
	})
})
