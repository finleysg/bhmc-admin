import type { DrizzleService } from "../../database"
import type { RegistrationRepository } from "../repositories/registration.repository"
import { EventRosterService } from "../services/event-roster.service"

function createService() {
	const tx = { tx: true }
	const repository = {
		findRegisteredSlots: jest.fn().mockResolvedValue([]),
		findFeesWithEventFeeAndFeeType: jest.fn().mockResolvedValue([]),
		findSlotGgIds: jest.fn().mockResolvedValue([]),
		clearSlotGgId: jest.fn().mockResolvedValue(undefined),
		setSlotGgId: jest.fn().mockResolvedValue(undefined),
	}
	const drizzle = {
		db: { transaction: jest.fn((fn: (t: unknown) => Promise<unknown>) => fn(tx)) },
	}
	const service = new EventRosterService(
		drizzle as unknown as DrizzleService,
		repository as unknown as RegistrationRepository,
	)
	return { service, repository, drizzle, tx }
}

describe("EventRosterService", () => {
	it("returns no players, without reading fees, when nobody is registered", async () => {
		const { service, repository } = createService()

		await expect(service.getRegisteredPlayers(1)).resolves.toEqual([])
		expect(repository.findFeesWithEventFeeAndFeeType).not.toHaveBeenCalled()
	})

	it("maps players by the Golf Genius id on their slot, skipping slots without one", async () => {
		const { service, repository } = createService()
		repository.findSlotGgIds.mockResolvedValue([
			{ ggId: "gg-1", id: 10, firstName: "Ann", lastName: "Lee", email: "a@x.com" },
			{ ggId: null, id: 11, firstName: "Bo", lastName: "Kim", email: "b@x.com" },
		])

		const map = await service.getPlayerMapForEvent(1)

		expect([...map.entries()]).toEqual([
			["gg-1", { id: 10, firstName: "Ann", lastName: "Lee", email: "a@x.com" }],
		])
	})

	it("assigns a Golf Genius id to one slot, clearing it from the event's other slots in one transaction", async () => {
		const { service, repository, drizzle, tx } = createService()

		await service.assignSlotGgId(1, 5, "gg-1")

		expect(drizzle.db.transaction).toHaveBeenCalledTimes(1)
		expect(repository.clearSlotGgId).toHaveBeenCalledWith(1, "gg-1", 5, tx)
		expect(repository.setSlotGgId).toHaveBeenCalledWith(5, "gg-1", tx)
	})
})
