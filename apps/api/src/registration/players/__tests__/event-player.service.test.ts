import { RegistrationTypeChoices, type ClubEvent } from "@repo/domain/types"

import { EventPlayerService } from "../event-player.service"

function createClubEvent(overrides: Partial<ClubEvent> = {}): ClubEvent {
	return {
		id: 100,
		eventType: "N",
		name: "Test Event",
		registrationType: RegistrationTypeChoices.MEMBER,
		canChoose: true,
		ghinRequired: false,
		startDate: "2025-06-15",
		status: "S",
		season: 2025,
		starterTimeInterval: 10,
		teamSize: 4,
		ageRestrictionType: "N",
		...overrides,
	}
}

/** An event in its priority window, in wave 1 (each wave lasts 30 minutes). */
function priorityWaveEvent(signupWaves: number, totalGroups: number): ClubEvent {
	const now = Date.now()
	return createClubEvent({
		signupWaves,
		totalGroups,
		prioritySignupStart: new Date(now - 10 * 60 * 1000).toISOString(),
		signupStart: new Date(now + (signupWaves * 30 - 10) * 60 * 1000).toISOString(),
		signupEnd: new Date(now + 24 * 60 * 60 * 1000).toISOString(),
	})
}

const slotAt = (id: number, startingOrder: number) => ({
	slot: {
		id,
		eventId: 100,
		holeId: 10,
		startingOrder,
		slot: 0,
		status: "A",
		registrationId: null,
		playerId: null,
		ggId: null,
		sessionId: null,
	},
	hole: { id: 10, holeNumber: 1, par: 4, courseId: 1 },
})

function setup(event: ClubEvent) {
	// One open slot in each of three waves: starting orders 0-3, 4-7, and 8-11.
	const registrations = {
		findAvailableSlots: jest.fn().mockResolvedValue([slotAt(1, 0), slotAt(2, 4), slotAt(3, 8)]),
	}
	const events = { getEventById: jest.fn().mockResolvedValue(event) }
	const service = new EventPlayerService(
		{} as never,
		{} as never,
		registrations as never,
		events as never,
		{} as never,
		{} as never,
		{} as never,
		{} as never,
		{} as never,
		{} as never,
		{} as never,
		{} as never,
	)
	return service
}

describe("EventPlayerService.openSpots", () => {
	it("leaves out starts in waves not open yet during the priority window", async () => {
		const result = await setup(priorityWaveEvent(3, 12)).openSpots(100, 1, 1)

		expect(result.map((s) => s.startingOrder)).toEqual([0])
	})

	it("offers every start during normal registration", async () => {
		const now = Date.now()
		const event = createClubEvent({
			signupWaves: 3,
			totalGroups: 12,
			prioritySignupStart: new Date(now - 2 * 60 * 60 * 1000).toISOString(),
			signupStart: new Date(now - 60 * 60 * 1000).toISOString(),
			signupEnd: new Date(now + 24 * 60 * 60 * 1000).toISOString(),
		})

		expect(await setup(event).openSpots(100, 1, 1)).toHaveLength(3)
	})

	it("offers every start when the event has no waves", async () => {
		const event = createClubEvent({
			signupWaves: null,
			totalGroups: 12,
			signupStart: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
			signupEnd: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
		})

		expect(await setup(event).openSpots(100, 1, 1)).toHaveLength(3)
	})

	it("offers only starts with room for the players", async () => {
		const event = createClubEvent({ signupWaves: null })

		expect(await setup(event).openSpots(100, 1, 2)).toHaveLength(0)
	})
})
