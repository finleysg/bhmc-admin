import { render, screen, within } from "@testing-library/react"

import type { CloseoutStep, EventCloseout } from "@repo/domain/types"

import { apiGet, apiRequest } from "../../../../../lib/server-api"

import CloseoutPage from "../page"

jest.mock("../../../../../lib/server-api", () => ({ apiGet: jest.fn(), apiRequest: jest.fn() }))
// The client parts have their own behavior (polling, dialogs); test them on their own.
jest.mock("../../preparation/components/step-actions", () => ({
	JobButton: ({ label, activeRunId }: { label: string; activeRunId: string | null }) => (
		<button>{activeRunId ? `Following ${activeRunId}` : label}</button>
	),
}))
jest.mock("../components/closeout-actions", () => ({
	ActionButton: ({ label }: { label: string }) => <button>{label}</button>,
	CloseEventButton: ({ again }: { again: boolean }) => (
		<button>{again ? "Close again" : "Close Event"}</button>
	),
}))

const TITLES: Record<CloseoutStep["key"], string> = {
	"import-scores": "Import Scores",
	"import-points": "Import Points",
	"import-results": "Import Results",
	"import-low-scores": "Import Low Scores",
	"import-champions": "Import Champions",
	"post-results": "Post the results",
	close: "Close Event",
}

const step = (key: CloseoutStep["key"], overrides: Partial<CloseoutStep> = {}): CloseoutStep => ({
	key,
	title: TITLES[key],
	state: "todo",
	doneAt: null,
	detail: `${key} detail`,
	errors: [],
	warnings: [],
	failed: null,
	...overrides,
})

async function renderPage(closeout: Partial<EventCloseout> = {}, running?: string) {
	jest.mocked(apiGet).mockResolvedValue({
		eventId: 7,
		applies: true,
		closed: false,
		steps: [
			step("import-results", { state: "done", doneAt: "2026-06-11T02:00:00.000Z" }),
			step("import-champions", { state: "stale" }),
			step("close"),
		],
		...closeout,
	})
	jest.mocked(apiRequest).mockResolvedValue({
		ok: true,
		data: running ? [{ actionName: "Import Results", status: "running", runId: running }] : [],
	})
	render(await CloseoutPage({ params: Promise.resolve({ eventId: "7" }) }))
}

describe("CloseoutPage", () => {
	it("shows each step that applies with its state and action", async () => {
		await renderPage()

		expect(apiGet).toHaveBeenCalledWith("/events/7/closeout")
		const steps = screen.getAllByRole("listitem")
		expect(steps).toHaveLength(3)
		expect(within(steps[0]).getByText("Done")).toBeInTheDocument()
		expect(
			within(steps[0]).getByRole("button", { name: "Import Results again" }),
		).toBeInTheDocument()
		expect(within(steps[1]).getByText("Out of date")).toBeInTheDocument()
		expect(
			within(steps[1]).getByRole("button", { name: "Import Champions again" }),
		).toBeInTheDocument()
		expect(within(steps[2]).getByRole("button", { name: "Close Event" })).toBeInTheDocument()
	})

	it("picks up an import that's still running", async () => {
		await renderPage({}, "run-9")
		expect(screen.getByRole("button", { name: "Following run-9" })).toBeInTheDocument()
	})

	it("shows a run that failed since the last one completed", async () => {
		await renderPage({
			steps: [
				step("import-results", {
					failed: { at: "2026-06-11T05:00:00.000Z", message: "Golf Genius timed out" },
				}),
			],
		})
		expect(screen.getByText(/Golf Genius timed out/)).toBeInTheDocument()
	})

	it("lists the errors a completed import recorded", async () => {
		await renderPage({
			steps: [
				step("import-results", {
					state: "done",
					errors: ["Net LG/LN - East: no purse", "Gross LG/LN - West: timeout"],
				}),
			],
		})
		expect(screen.getByText("2 errors in the last run")).toBeInTheDocument()
		expect(screen.getByText("Net LG/LN - East: no purse")).toBeInTheDocument()
		expect(screen.getByText("Gross LG/LN - West: timeout")).toBeInTheDocument()
	})

	it("shows a warning once, however many steps carry it", async () => {
		const warnings = ["Skins pay out $2,182.00, but players paid $1,110.00"]
		await renderPage({
			steps: [step("import-results", { warnings }), step("close", { warnings })],
		})
		expect(screen.getByRole("alert")).toHaveTextContent("Skins pay out $2,182.00")
	})

	it("offers a preview of the results PDF and posting it", async () => {
		await renderPage({ steps: [step("post-results")] })
		expect(screen.getByRole("link", { name: "Preview" })).toHaveAttribute(
			"href",
			"/api/events/7/results-pdf",
		)
		expect(screen.getByRole("button", { name: "Post the results" })).toBeInTheDocument()
	})

	it("marks a closed event", async () => {
		await renderPage({ closed: true, steps: [step("close", { state: "done" })] })
		expect(screen.getByText("Closed")).toBeInTheDocument()
		expect(screen.getByRole("button", { name: "Close again" })).toBeInTheDocument()
	})

	it("offers no actions before the event is played", async () => {
		await renderPage({ applies: false })
		expect(screen.queryByRole("button")).not.toBeInTheDocument()
		expect(screen.getByText(/applies from the first day of play/)).toBeInTheDocument()
	})
})
