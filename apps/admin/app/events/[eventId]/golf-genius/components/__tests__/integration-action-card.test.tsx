import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"

import type { IntegrationLog, RosterSyncPreview } from "@repo/domain/types"

import IntegrationActionCard from "../integration-action-card"

// jsdom has no <dialog>.showModal; render the legacy modal's content when open.
jest.mock("../../../../../components/ui/modal", () => ({
	Modal: ({ isOpen, title, children }: { isOpen: boolean; title?: string; children: ReactNode }) =>
		isOpen ? (
			<div role="dialog" aria-label={title}>
				{children}
			</div>
		) : null,
}))
jest.mock("../integration-progress", () => ({
	__esModule: true,
	default: () => <div>progress</div>,
}))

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

describe("IntegrationActionCard: Export Roster", () => {
	const preview: RosterSyncPreview = {
		eventId: 7,
		planId: "plan-abc",
		add: [{ slotId: 1, name: "Pat Smith" }],
		update: [{ memberId: "m2", slotId: 2, name: "Lee Jones", changes: ["bhmc_skins"] }],
		remove: [{ memberId: "m3", name: "Sam Dropped" }],
		unchanged: 40,
	}
	let fetchMock: jest.Mock

	beforeEach(() => {
		// jsdom has no Response; the card only reads ok and json().
		const reply = (body: unknown) =>
			Promise.resolve({ ok: true, json: () => Promise.resolve(body) })
		fetchMock = jest.fn((url: string) => {
			if (url.endsWith("/roster/preview")) return reply(preview)
			if (url.includes("/jobs/export-roster")) return reply({ runId: "run-9" })
			// The run poll: still running.
			return reply(log({ status: "running", runId: "run-9" }))
		})
		global.fetch = fetchMock
	})

	it("previews first, then applies exactly the previewed plan", async () => {
		render(<IntegrationActionCard eventId={7} actionName="Export Roster" enabled logs={[]} />)

		await userEvent.click(screen.getByRole("button", { name: "Start" }))

		const dialog = await screen.findByRole("dialog", { name: "Sync roster to Golf Genius" })
		expect(dialog).toHaveTextContent("Remove 1")
		expect(dialog).toHaveTextContent("Sam Dropped")
		expect(dialog).toHaveTextContent("Lee Jones (bhmc_skins)")
		expect(dialog).toHaveTextContent("40 players are already up to date")
		// Nothing has been written yet.
		expect(fetchMock).not.toHaveBeenCalledWith(expect.stringContaining("/jobs/"), expect.anything())

		await userEvent.click(screen.getByRole("button", { name: "Apply 3 changes" }))

		await waitFor(() =>
			expect(fetchMock).toHaveBeenCalledWith(
				"/api/golfgenius/events/7/jobs/export-roster",
				expect.objectContaining({ method: "POST", body: JSON.stringify({ planId: "plan-abc" }) }),
			),
		)
	})

	it("writes nothing when the preview is cancelled", async () => {
		render(<IntegrationActionCard eventId={7} actionName="Export Roster" enabled logs={[]} />)

		await userEvent.click(screen.getByRole("button", { name: "Start" }))
		await userEvent.click(await screen.findByRole("button", { name: "Cancel" }))

		expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
		expect(fetchMock).toHaveBeenCalledTimes(1)
	})
})
