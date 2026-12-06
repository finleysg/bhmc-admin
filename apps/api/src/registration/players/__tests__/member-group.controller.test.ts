import type { AuthenticatedRequest } from "../../../auth"
import type { EventsService } from "../../../events"
import type { EventPlayerService } from "../event-player.service"
import { MemberGroupController } from "../member-group.controller"

const group = {
	id: 9,
	slots: [
		{
			id: 1,
			status: "R",
			playerId: 100,
			fees: [
				{ id: 11, refundable: true },
				{ id: 12, refundable: false },
			],
		},
		{ id: 2, status: "R", playerId: 200, fees: [{ id: 21, refundable: true }] },
		{ id: 3, status: "A", playerId: null, fees: [] },
	],
}

function setup(signupEnd: string | null) {
	const service = {
		groupIdOf: jest.fn().mockResolvedValue(9),
		group: jest.fn().mockResolvedValue(group),
		drop: jest.fn().mockResolvedValue({ droppedCount: 1, refunds: [] }),
		move: jest.fn().mockResolvedValue({ movedCount: 2, registrationId: 9 }),
	}
	const events = { getEventById: jest.fn().mockResolvedValue({ id: 5, signupEnd }) }
	const controller = new MemberGroupController(
		service as unknown as EventPlayerService,
		events as unknown as EventsService,
	)
	const req = { user: { id: 7, playerId: 100 } } as AuthenticatedRequest
	return { controller, service, req }
}

const member = { kind: "member", userId: 7, playerId: 100 }

describe("MemberGroupController", () => {
	it("refunds the dropped players' Stripe fees before signups end", async () => {
		const { controller, service, req } = setup(new Date(Date.now() + 86_400_000).toISOString())

		await controller.drop(5, { slotIds: [2] }, req)

		expect(service.drop).toHaveBeenCalledWith(5, 9, { slotIds: [2], refundFeeIds: [21] }, member)
	})

	it("refunds nothing after signups end", async () => {
		const { controller, service, req } = setup(new Date(Date.now() - 86_400_000).toISOString())

		await controller.drop(5, { slotIds: [1, 2] }, req)

		expect(service.drop).toHaveBeenCalledWith(5, 9, { slotIds: [1, 2], refundFeeIds: [] }, member)
	})

	it("moves every player of the caller's group", async () => {
		const { controller, service, req } = setup(null)

		await controller.move(5, { holeId: 4, startingOrder: 1 }, req)

		expect(service.move).toHaveBeenCalledWith(
			5,
			9,
			{ slotIds: [1, 2], holeId: 4, startingOrder: 1 },
			member,
		)
	})
})
