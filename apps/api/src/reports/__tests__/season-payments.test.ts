import { buildSeasonPayments } from "../season-payments"

describe("buildSeasonPayments", () => {
	it("counts cash, but not a waived payment, as made another way", () => {
		const event = { eventId: 1, name: "Opener", eventType: "N", startDate: "2027-05-05" }
		const offline = (code: string, amount: string) => ({
			eventId: 1,
			code,
			amount,
			transactionFee: "0.00",
		})
		const report = buildSeasonPayments(
			2027,
			[event],
			[offline("Waived", "0.00"), offline("Cash", "15.00")],
			[],
		)
		expect(report.totals).toMatchObject({ onlinePayments: 0, otherPayments: 1 })
		expect(report.events[0]).toMatchObject({ onlinePayments: 0, otherPayments: 1 })
	})
})
