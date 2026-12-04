import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import type { RosterSyncPreview } from "@repo/domain/types"

import { previewRosterSync, readRun, startJob } from "../../actions"
import { JobButton, RosterSyncButton } from "../step-actions"

jest.mock("../../actions", () => ({
	previewRosterSync: jest.fn(),
	readRun: jest.fn(),
	startJob: jest.fn(),
	syncEvent: jest.fn(),
}))
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }))

const preview: RosterSyncPreview = {
	eventId: 7,
	planId: "plan-abc",
	add: [{ slotId: 1, name: "Pat Smith" }],
	update: [{ memberId: "m2", slotId: 2, name: "Lee Jones", changes: ["bhmc_skins"] }],
	remove: [{ memberId: "m3", name: "Sam Dropped" }],
	unchanged: 40,
}

const running = {
	ok: true as const,
	data: {
		status: "running",
		progress: { totalPlayers: 3, processedPlayers: 1, message: "Add Pat Smith" },
	},
}

describe("RosterSyncButton", () => {
	beforeEach(() => jest.clearAllMocks())

	it("previews first, then applies exactly the previewed plan and follows its progress", async () => {
		jest.mocked(previewRosterSync).mockResolvedValue({ ok: true, data: preview })
		jest.mocked(startJob).mockResolvedValue({ ok: true, data: "run-9" })
		jest.mocked(readRun).mockResolvedValue(running as never)
		render(<RosterSyncButton eventId={7} activeRunId={null} />)

		await userEvent.click(screen.getByRole("button", { name: "Sync Roster" }))

		const dialog = await screen.findByRole("dialog")
		expect(dialog).toHaveTextContent("Remove 1 (no longer registered)")
		expect(dialog).toHaveTextContent("Sam Dropped")
		expect(dialog).toHaveTextContent("Lee Jones (bhmc_skins)")
		expect(startJob).not.toHaveBeenCalled()

		await userEvent.click(screen.getByRole("button", { name: "Apply 3 changes" }))

		expect(startJob).toHaveBeenCalledWith(7, "export-roster", "plan-abc")
		expect(await screen.findByText("1 of 3: Add Pat Smith")).toBeInTheDocument()
		expect(readRun).toHaveBeenCalledWith(7, "run-9")
	})

	it("writes nothing when the preview is cancelled", async () => {
		jest.mocked(previewRosterSync).mockResolvedValue({ ok: true, data: preview })
		render(<RosterSyncButton eventId={7} activeRunId={null} />)

		await userEvent.click(screen.getByRole("button", { name: "Sync Roster" }))
		await userEvent.click(await screen.findByRole("button", { name: "Cancel" }))

		await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
		expect(startJob).not.toHaveBeenCalled()
	})

	it("follows a run that was already going when the page loaded", async () => {
		jest.mocked(readRun).mockResolvedValue(running as never)
		render(<RosterSyncButton eventId={7} activeRunId="run-5" />)

		expect(await screen.findByText(/1 of 3/)).toBeInTheDocument()
		expect(readRun).toHaveBeenCalledWith(7, "run-5")
	})
})

describe("following a run", () => {
	beforeEach(() => jest.clearAllMocks())

	it("keeps checking after a read fails outright, and finishes when the job does", async () => {
		jest
			.mocked(readRun)
			.mockRejectedValueOnce(new Error("Failed to fetch"))
			.mockResolvedValue({
				ok: true,
				data: { status: "complete", actionName: "Export Roster", progress: null },
			} as never)
		render(<RosterSyncButton eventId={7} activeRunId="run-5" />)

		expect(
			await screen.findByRole("button", { name: "Sync Roster" }, { timeout: 5000 }),
		).toBeInTheDocument()
		expect(readRun).toHaveBeenCalledTimes(2)
	})
})

describe("JobButton", () => {
	beforeEach(() => jest.clearAllMocks())

	it("starts the job and returns to the button when it finishes", async () => {
		jest.mocked(startJob).mockResolvedValue({ ok: true, data: "run-3" })
		jest.mocked(readRun).mockResolvedValue({
			ok: true,
			data: { status: "complete", actionName: "Import Teesheet", progress: null },
		} as never)
		render(
			<JobButton eventId={7} job="import-teesheet" label="Import Tee Sheet" activeRunId={null} />,
		)

		await userEvent.click(screen.getByRole("button", { name: "Import Tee Sheet" }))

		expect(startJob).toHaveBeenCalledWith(7, "import-teesheet")
		await waitFor(() => expect(readRun).toHaveBeenCalledWith(7, "run-3"))
		expect(await screen.findByRole("button", { name: "Import Tee Sheet" })).toBeInTheDocument()
	})
})
