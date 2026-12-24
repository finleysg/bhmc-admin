import type { AlertType } from "@repo/domain/types"

import { AlertsService } from "../alerts.service"
import type { AlertFinding, AlertSource } from "../alerts.types"

const today = new Date("2027-01-12T13:00:00Z")

function source(name: string, findings: AlertFinding[]): AlertSource {
	return { name, findings: jest.fn().mockResolvedValue(findings) }
}

const finding = (title: string, alert: AlertType = "play-readiness"): AlertFinding => ({
	alert,
	source: "Readiness",
	title,
	detail: `${title} detail`,
})

function setup(sources: AlertSource[], subscribers: Partial<Record<AlertType, string[]>> = {}) {
	const subscriptions = {
		emailsFor: jest.fn((alert: AlertType) => Promise.resolve(subscribers[alert] ?? [])),
	}
	const mail = { sendEmail: jest.fn().mockResolvedValue(undefined) }
	const service = new AlertsService(sources, subscriptions as never, mail as never)
	return { service, subscriptions, mail }
}

describe("AlertsService", () => {
	it("sends nothing when there are no findings", async () => {
		const { service, mail } = setup([source("Readiness", [])])

		expect(await service.run(today)).toEqual({ sent: 0, failed: 0 })
		expect(mail.sendEmail).not.toHaveBeenCalled()
	})

	it("sends one digest per admin with all of their findings", async () => {
		const { service, mail } = setup(
			[source("Readiness", [finding("Fees missing"), finding("Dates out of order")])],
			{ "play-readiness": ["ann@example.com", "bob@example.com"] },
		)

		expect(await service.run(today)).toEqual({ sent: 2, failed: 0 })
		expect(mail.sendEmail).toHaveBeenCalledTimes(2)
		expect(mail.sendEmail).toHaveBeenCalledWith(
			expect.objectContaining({ to: "ann@example.com", subject: "BHMC admin alerts: 2 items" }),
		)
	})

	it("sends one copy of a finding to an address two accounts share", async () => {
		const { service } = setup([source("Readiness", [finding("Fees missing")])], {
			"play-readiness": ["ann@example.com", "Ann@Example.com "],
		})

		expect(await service.plan(today)).toEqual([
			{
				email: "ann@example.com",
				findings: [{ source: "Readiness", title: "Fees missing", detail: "Fees missing detail" }],
			},
		])
	})

	it("sends each alert only to those who opted in to it", async () => {
		const { service } = setup(
			[
				source("Readiness", [finding("Fees missing")]),
				source("Payouts", [
					finding("Credit not posted", "credit-not-posted"),
					finding("Cash not delivered", "cash-not-delivered"),
				]),
			],
			{ "play-readiness": ["ann@example.com"], "credit-not-posted": ["treasurer@example.com"] },
		)

		const plan = await service.plan(today)

		expect(plan.map((d) => [d.email, d.findings.map((f) => f.title)])).toEqual([
			["ann@example.com", ["Fees missing"]],
			["treasurer@example.com", ["Credit not posted"]],
		])
	})

	it("looks up each alert's subscribers once per run", async () => {
		const { service, subscriptions } = setup([source("Readiness", [finding("A"), finding("B")])])

		await service.plan(today)

		expect(subscriptions.emailsFor).toHaveBeenCalledTimes(1)
	})

	it("keeps sending after one recipient fails", async () => {
		const { service, mail } = setup([source("Readiness", [finding("Fees missing")])], {
			"play-readiness": ["ann@example.com", "bob@example.com"],
		})
		mail.sendEmail.mockRejectedValueOnce(new Error("smtp down"))

		expect(await service.run(today)).toEqual({ sent: 1, failed: 1 })
		expect(mail.sendEmail).toHaveBeenCalledTimes(2)
	})
})
