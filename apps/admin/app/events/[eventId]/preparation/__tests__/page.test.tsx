import { render, screen, within } from "@testing-library/react"

import type { EventPreparation, PreparationStep, ReadinessFinding } from "@repo/domain/types"

import { apiGet, apiRequest } from "../../../../../lib/server-api"

import PreparationPage from "../page"

jest.mock("../../../../../lib/server-api", () => ({ apiGet: jest.fn(), apiRequest: jest.fn() }))
// The client parts have their own behavior (polling, uploads, dialogs); test them on their own.
jest.mock("../components/step-actions", () => ({
	SyncEventButton: () => <button>Sync Event</button>,
	RosterSyncButton: ({ activeRunId }: { activeRunId: string | null }) => (
		<button>{activeRunId ? `Following ${activeRunId}` : "Sync Roster"}</button>
	),
	JobButton: ({ label }: { label: string }) => <button>{label}</button>,
}))
jest.mock("../components/documents-upload", () => ({
	DocumentsUpload: () => <div>Upload area</div>,
}))
jest.mock("../../readiness/components/warning-button", () => ({
	WarningButton: ({ dismissed }: { dismissed: boolean }) => (
		<button>{dismissed ? "Restore" : "Dismiss"}</button>
	),
}))

const step = (
	key: PreparationStep["key"],
	overrides: Partial<PreparationStep> = {},
): PreparationStep => ({
	key,
	title: key,
	kind: key === "golf-genius-setup" || key === "link" || key === "documents" ? "manual" : "system",
	state: "done",
	doneAt: null,
	detail: `${key} detail`,
	...overrides,
})

const finding = (overrides: Partial<ReadinessFinding>): ReadinessFinding => ({
	code: "play-roster-changed",
	subject: "",
	severity: "warning",
	what: "Registrations changed since the last roster sync: 1 drop.",
	why: "Golf Genius still has the old roster.",
	fix: "Run Sync Roster again before play.",
	tab: "preparation",
	dismissed: false,
	...overrides,
})

async function renderPage(
	preparation: Partial<EventPreparation> = {},
	options: { running?: string; documents?: unknown[] } = {},
) {
	jest.mocked(apiGet).mockImplementation((path: string) =>
		Promise.resolve(
			path.includes("/preparation")
				? {
						eventId: 7,
						applies: true,
						steps: [
							step("link"),
							step("sync-roster", { state: "stale" }),
							step("golf-genius-setup"),
							step("import-teesheet"),
							step("documents", { state: "todo" }),
						],
						readiness: {
							eventId: 7,
							milestone: "play",
							applies: true,
							level: "yellow",
							findings: [],
						},
						...preparation,
					}
				: { id: 7, ggId: "9001" },
		),
	)
	jest.mocked(apiRequest).mockImplementation((path: string) =>
		Promise.resolve(
			path.includes("/logs")
				? {
						ok: true,
						data: options.running
							? [{ actionName: "Export Roster", status: "running", runId: options.running }]
							: [],
					}
				: { ok: true, data: options.documents ?? [] },
		),
	)
	render(await PreparationPage({ params: Promise.resolve({ eventId: "7" }) }))
}

describe("PreparationPage", () => {
	it("reads the preparation live and shows each step with its state and action", async () => {
		await renderPage()

		expect(apiGet).toHaveBeenCalledWith("/events/7/preparation?live=true")
		const steps = screen.getAllByRole("listitem")
		expect(within(steps[1]).getByText("Out of date")).toBeInTheDocument()
		expect(within(steps[1]).getByRole("button", { name: "Sync Roster" })).toBeInTheDocument()
		expect(within(steps[2]).getByRole("link", { name: "Open in Golf Genius" })).toHaveAttribute(
			"href",
			"https://www.golfgenius.com/leagues/9001",
		)
		expect(within(steps[3]).getByRole("button", { name: "Import Tee Sheet" })).toBeInTheDocument()
		expect(within(steps[4]).getByText("Upload area")).toBeInTheDocument()
	})

	it("picks up a roster sync that's still running", async () => {
		await renderPage({}, { running: "run-9" })
		expect(screen.getByRole("button", { name: "Following run-9" })).toBeInTheDocument()
	})

	it("lists posted documents with their public and library links", async () => {
		process.env.PUBLIC_NEXT_URL = "https://bhmc.test"
		await renderPage(
			{},
			{
				documents: [
					{ id: 4, title: "Teesheet", documentType: "T", updatedAt: "2026-12-03T23:38:08Z" },
				],
			},
		)

		expect(screen.getByText("Tee Times: Teesheet")).toBeInTheDocument()
		expect(screen.getByRole("link", { name: "Public link" })).toHaveAttribute(
			"href",
			"https://bhmc.test/api/library/4",
		)
		expect(screen.getByRole("link", { name: "In the library" })).toHaveAttribute(
			"href",
			"/library/files/4",
		)
	})

	it("leaves out the public link when the public site's address isn't configured", async () => {
		delete process.env.PUBLIC_NEXT_URL
		delete process.env.NEXT_PUBLIC_SITE_URL
		await renderPage(
			{},
			{
				documents: [
					{ id: 4, title: "Teesheet", documentType: "T", updatedAt: "2026-12-03T23:38:08Z" },
				],
			},
		)

		expect(screen.queryByRole("link", { name: "Public link" })).not.toBeInTheDocument()
		expect(screen.getByRole("link", { name: "In the library" })).toBeInTheDocument()
	})

	it("lists Ready to Play findings by severity, with dismiss and restore", async () => {
		await renderPage({
			readiness: {
				eventId: 7,
				milestone: "play",
				applies: true,
				level: "red",
				findings: [
					finding({
						code: "play-teesheet-document-missing",
						severity: "blocking",
						what: "The tee sheet isn't posted.",
					}),
					finding({}),
					finding({
						code: "play-flights-document-missing",
						what: "No flights report.",
						dismissed: true,
					}),
				],
			},
		})

		expect(screen.getByText("Not ready to play: 1 blocking, 1 warning.")).toBeInTheDocument()
		for (const heading of ["Blocking", "Warnings", "Dismissed"]) {
			expect(screen.getByRole("heading", { name: heading })).toBeInTheDocument()
		}
		expect(screen.getByRole("button", { name: "Dismiss" })).toBeInTheDocument()
		expect(screen.getByRole("button", { name: "Restore" })).toBeInTheDocument()
	})

	it("says when Ready to Play doesn't apply", async () => {
		await renderPage({ applies: false })
		expect(
			screen.getByText(/Ready to Play applies from when registration opens/),
		).toBeInTheDocument()
	})
})
