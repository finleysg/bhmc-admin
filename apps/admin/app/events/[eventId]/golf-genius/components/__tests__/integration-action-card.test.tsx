import { render, screen } from "@testing-library/react"

import type { IntegrationLog } from "@repo/domain/types"

import IntegrationActionCard from "../integration-action-card"

function log(overrides: Partial<IntegrationLog>): IntegrationLog {
	return {
		id: 1,
		actionName: "Export Roster",
		actionDate: "2026-12-02T20:00:00Z",
		details: null,
		eventId: 7,
		isSuccessful: true,
		runId: "run-1",
		status: "complete",
		progress: null,
		finishedAt: "2026-12-02T20:01:00Z",
		...overrides,
	}
}

describe("IntegrationActionCard", () => {
	it("shows a failed last run as failed, with its message, after a remount", () => {
		render(
			<IntegrationActionCard
				eventId={7}
				actionName="Export Roster"
				enabled
				logs={[
					log({
						status: "error",
						isSuccessful: false,
						details: JSON.stringify({ error: "Golf Genius roster fetch failed", result: null }),
					}),
				]}
			/>,
		)

		expect(screen.getByText(/failed: Golf Genius roster fetch failed/)).toBeInTheDocument()
		expect(screen.getByText("✗")).toBeInTheDocument()
	})

	it("shows a clean completed run with a check", () => {
		render(
			<IntegrationActionCard
				eventId={7}
				actionName="Export Roster"
				enabled
				logs={[log({ details: JSON.stringify({ errors: [] }) })]}
			/>,
		)

		expect(screen.getByText(/0 errors/)).toBeInTheDocument()
		expect(screen.getByText("✓")).toBeInTheDocument()
	})
})
