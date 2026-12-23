import * as ExcelJS from "exceljs"

import type { FinanceReport, PaymentReportRow } from "@repo/domain/types"

import { ReportsService } from "../../src/reports/reports.service"
import { refund, round, tournament, tournamentResult } from "../../src/database"
import { createTestApp, TestApp } from "./support/app"
import { closeTestDb, resetDb, testDb } from "./support/db"
import { createEvent, createRegistration, createUser, payFee, TestUser } from "./support/factories"

describe("finance and payment reports", () => {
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

	/** Three $15 fees: online, online and refunded from the dashboard, and cash; then a $25 untyped payout. */
	beforeEach(async () => {
		await resetDb()
		admin = await createUser({ roles: ["event-admin"] })
		const evt = await createEvent()
		eventId = evt.id
		const players = [await createUser(), await createUser(), await createUser()]
		const { slotIds } = await createRegistration(eventId, players)
		await payFee(eventId, players[0], slotIds[0])
		const refundedPayment = await payFee(eventId, players[1], slotIds[1])
		await payFee(eventId, players[2], slotIds[2], { code: "Cash" })
		await testDb()
			.insert(refund)
			.values([
				{
					refundCode: "re_dashboard",
					refundAmount: "15.74",
					confirmed: 1,
					refundDate: "2026-06-11 02:00:00",
					issuerId: admin.id,
					paymentId: refundedPayment.paymentId,
				},
				{
					refundCode: "pending-abc",
					refundAmount: "5.00",
					confirmed: 0,
					refundDate: "2026-06-11 02:00:00",
					issuerId: admin.id,
					paymentId: refundedPayment.paymentId,
				},
			])
		const [r] = await testDb()
			.insert(round)
			.values({ eventId, roundNumber: 1, roundDate: "2027-05-05", ggId: "1" })
		const [tour] = await testDb()
			.insert(tournament)
			.values({ eventId, roundId: r.insertId, name: "Net", format: "stroke", isNet: 1, ggId: "2" })
		await testDb().insert(tournamentResult).values({
			tournamentId: tour.insertId,
			playerId: players[0].playerId,
			position: 1,
			amount: "25.00",
			payoutStatus: "Confirmed",
		})
	})

	it("reports refunds, cash and untyped payouts", async () => {
		const res = await t.http(admin).get(`/reports/events/${eventId}/finance`).expect(200)
		const report = res.body as FinanceReport
		const amount = (section: string, label: string) =>
			report.sections.find((s) => s.title === section)?.lines.find((l) => l.label === label)?.amount

		expect(amount("How it was paid", "Online (Stripe)")).toBe(31.48)
		expect(amount("How it was paid", "Cash")).toBe(15)
		expect(amount("Refunds", "Total refunds")).toBe(15.74)
		expect(amount("Payouts", "No payout type")).toBe(25)
		// 46.48 collected - 15.74 refunded - 25 paid out - 1.48 to Stripe
		expect(amount("Balance", "Balance")).toBe(4.26)
		expect(report.warnings).toHaveLength(2)
	})

	it("excludes unsent refunds from the payment report's total, and shows club time", async () => {
		const res = await t.http(admin).get(`/reports/events/${eventId}/payments`).expect(200)
		const row = (res.body as PaymentReportRow[]).find((p) => p.refunds.length > 0)!
		expect(row.refunds).toHaveLength(2)
		expect(row.amountRefunded).toBe(15.74)
		expect(row.refunds[0].refundDate).toBe("2026-06-10 9:00 PM")
	})

	it("puts the detail in the Excel files", async () => {
		const reports = t.app.get(ReportsService)
		const load = async (buffer: Buffer) => {
			const workbook = new ExcelJS.Workbook()
			await workbook.xlsx.load(buffer as unknown as ArrayBuffer)
			return workbook
		}
		const finance = await load(await reports.generateFinanceReportExcel(eventId))
		expect(finance.worksheets.map((w) => w.name)).toEqual(["Finance Report", "Detail"])
		expect(finance.getWorksheet("Detail")!.rowCount).toBeGreaterThan(5)
		const payments = await load(await reports.generatePaymentReportExcel(eventId))
		expect(payments.getWorksheet("Fees")!.rowCount).toBe(4)
		expect(payments.getWorksheet("Refunds")!.rowCount).toBe(3)
	})
})
