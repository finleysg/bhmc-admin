import { ConflictException } from "@nestjs/common"
import type { AuthUser } from "@repo/domain/types"

import type { CloseoutService, ResultsPdfService } from "../../closeout"
import type { DirectPaymentsService } from "../../direct-payments"
import type { PayoutsService } from "../../payouts"
import type { ContentService } from "../../content"
import type { DocumentsService } from "../../documents"
import type { EventSetupService } from "../../events/setup/event-setup.service"
import type { SeasonFeeChangeService } from "../../events/setup/season-fee-change.service"
import type { SeasonRollForwardService } from "../../events/setup/season-roll-forward.service"
import type { PublicSiteService } from "../../public-site"
import type { GolfGeniusJobsService } from "../../golfgenius/services/golf-genius-jobs.service"
import type { RosterExportService } from "../../golfgenius/services/roster-export.service"
import type { PreparationService, ReadinessService } from "../../readiness"
import type { LibraryService } from "../../library"
import type { PhotosService } from "../../photos"
import type { FeeTypesService, PoliciesService, RecordsService } from "../../records"
import type { EventPlayerService, PlayerService } from "../../registration"
import type { ReportsService } from "../../reports"
import type { InspectorService } from "../../registration/inspector/inspector.service"
import { McpTools, type ToolContext } from "../mcp-tools"

const user = (groups: string[], isSuperuser = false): AuthUser => ({
	id: 7,
	email: "op@example.com",
	firstName: "Op",
	lastName: "Erator",
	isActive: true,
	isStaff: false,
	isSuperuser,
	ghin: null,
	birthDate: null,
	playerId: 70,
	groups,
})

describe("McpTools", () => {
	const feeChange = { preview: jest.fn(), apply: jest.fn() }
	const readiness = {
		forEvent: jest.fn(),
		forSeason: jest.fn(),
		dismiss: jest.fn(),
		restore: jest.fn(),
	}
	const publicSite = { revalidate: jest.fn().mockResolvedValue(undefined) }
	const eventSetup = { listFeeTypes: jest.fn().mockResolvedValue([{ id: 3, name: "Cart Fee" }]) }
	const library = {
		file: jest.fn(),
		contents: jest.fn(),
		versionUrl: jest.fn(),
		setFileTags: jest.fn(),
		updateFile: jest.fn(),
		createFolder: jest.fn(),
		updateFolder: jest.fn(),
		moveFiles: jest.fn(),
		deleteFiles: jest.fn(),
		updateFilesTags: jest.fn(),
	}
	const documents = {
		list: jest.fn(),
		get: jest.fn(),
		update: jest.fn(),
		codes: jest.fn(),
		slot: jest.fn(),
		slots: jest.fn(),
		createStatic: jest.fn(),
		updateStatic: jest.fn(),
		updateCode: jest.fn(),
	}
	const content = {
		pageContents: jest.fn(),
		pageContent: jest.fn(),
		updatePageContent: jest.fn(),
		contactMessages: jest.fn(),
	}
	const photos = {
		list: jest.fn(),
		get: jest.fn(),
		update: jest.fn(),
		tags: jest.fn(),
		tag: jest.fn(),
		renameTag: jest.fn(),
		deleteTag: jest.fn(),
	}
	const records = {
		aces: jest.fn(),
		ace: jest.fn(),
		createAce: jest.fn(),
		updateAce: jest.fn(),
		deleteAce: jest.fn(),
		damCups: jest.fn(),
		damCup: jest.fn(),
		damCupForSeason: jest.fn(),
		boardMembers: jest.fn(),
		createDamCup: jest.fn(),
		updateDamCup: jest.fn(),
	}
	const players = { searchPlayers: jest.fn() }
	const feeTypes = {
		list: jest.fn(),
		get: jest.fn(),
		create: jest.fn(),
		update: jest.fn(),
		delete: jest.fn(),
	}
	const policies = {
		list: jest.fn(),
		get: jest.fn(),
		create: jest.fn(),
		update: jest.fn(),
		delete: jest.fn(),
	}
	const preparation = { forEvent: jest.fn() }
	const golfGeniusJobs = {
		start: jest.fn(),
		run: jest.fn(),
		syncEvent: jest.fn(),
		importLowScores: jest.fn(),
		importChampions: jest.fn(),
	}
	const rosterExport = { previewRosterSync: jest.fn() }
	const closeout = {
		forEvent: jest.fn(),
		close: jest.fn(),
		lowScores: jest.fn(),
		champions: jest.fn(),
	}
	const reports = {
		getEventResultsReport: jest.fn(),
		getPointsReport: jest.fn(),
		getPaymentReport: jest.fn(),
		getFinanceReport: jest.fn(),
	}
	const resultsPdf = { layout: jest.fn(), post: jest.fn() }
	const eventPlayers = {
		list: jest.fn(),
		group: jest.fn(),
		openSpots: jest.fn(),
		planDrop: jest.fn(),
		drop: jest.fn(),
		planMove: jest.fn(),
		move: jest.fn(),
		planReplace: jest.fn(),
		replace: jest.fn(),
		planSwap: jest.fn(),
		swap: jest.fn(),
		updateNotes: jest.fn(),
		planAdd: jest.fn(),
		add: jest.fn(),
	}
	const payouts = { forSeason: jest.fn(), forEvent: jest.fn(), settle: jest.fn() }
	const tools = new McpTools(
		readiness as unknown as ReadinessService,
		{} as InspectorService,
		{} as SeasonRollForwardService,
		feeChange as unknown as SeasonFeeChangeService,
		eventSetup as unknown as EventSetupService,
		publicSite as unknown as PublicSiteService,
		library as unknown as LibraryService,
		content as unknown as ContentService,
		documents as unknown as DocumentsService,
		photos as unknown as PhotosService,
		records as unknown as RecordsService,
		players as unknown as PlayerService,
		feeTypes as unknown as FeeTypesService,
		policies as unknown as PoliciesService,
		preparation as unknown as PreparationService,
		golfGeniusJobs as unknown as GolfGeniusJobsService,
		rosterExport as unknown as RosterExportService,
		closeout as unknown as CloseoutService,
		reports as unknown as ReportsService,
		resultsPdf as unknown as ResultsPdfService,
		eventPlayers as unknown as EventPlayerService,
		payouts as unknown as PayoutsService,
		{} as DirectPaymentsService,
	)
	const ctx: ToolContext = { user: user(["Event Admin"]), audit: { actorId: 7, client: "mcp" } }
	const byName = (name: string) => tools.all.find((t) => t.name === name)!
	const run = (name: string, args: unknown, as: ToolContext = ctx) => {
		const t = byName(name)
		return tools.call(t, t.inputSchema ? t.inputSchema.parse(args) : args, as)
	}
	const board: ToolContext = { user: user(["Board"]), audit: { actorId: 7, client: "mcp" } }
	const docAdmin: ToolContext = {
		user: user(["Board", "Document Admin"]),
		audit: { actorId: 7, client: "mcp" },
	}

	beforeEach(() => jest.clearAllMocks())

	it("previews settling payouts, and settles only with apply", async () => {
		payouts.forEvent.mockResolvedValue({
			groups: [{ method: "Cash", status: "Confirmed", readyTotal: 40, players: [] }],
			warnings: ["Skins pay out $40"],
		})
		const args = { eventId: 721, method: "Cash" }

		const preview = await run("settle_event_payouts", args)
		expect(JSON.parse(preview.content[0].text)).toMatchObject({
			dryRun: true,
			wouldMark: 40,
			warnings: ["Skins pay out $40"],
		})
		expect(payouts.settle).not.toHaveBeenCalled()

		await run("settle_event_payouts", { ...args, apply: true })
		expect(payouts.settle).toHaveBeenCalledWith(
			721,
			{ method: "Cash", notify: true },
			ctx.audit,
			false,
		)
	})

	it("offers each user only the tools their roles allow", () => {
		const names = (u: AuthUser) => tools.forUser(u).map((t) => t.name)
		expect(names(user(["Club Admin"]))).toContain("set_club_document")
		expect(names(user(["Club Admin"]))).not.toContain("change_season_fee")
		expect(names(user(["Event Admin"]))).toContain("list_documents")
		expect(names(user(["Event Admin"]))).not.toContain("set_club_document")
		expect(names(user(["Event Admin"]))).toContain("change_season_fee")
		expect(names(user([], true))).toHaveLength(tools.all.length)
		expect(names(user(["Event Admin"])).filter((n) => n.includes("library"))).toEqual([])
		const boardTools = names(user(["Board"]))
		expect(boardTools[0]).toBe("whoami")
		expect(boardTools.slice(1).every((n) => n.includes("library"))).toBe(true)
		expect(boardTools).toContain("get_library_file_text")
	})

	it("previews a fee change without apply, resolving the fee type by name", async () => {
		feeChange.preview.mockResolvedValue({ items: [] })
		const result = await run("change_season_fee", {
			season: 2027,
			feeType: "cart fee",
			fromAmount: 14,
			toAmount: 15,
		})
		expect(feeChange.preview).toHaveBeenCalledWith({
			season: 2027,
			feeTypeId: 3,
			fromAmount: 14,
			toAmount: 15,
			eventType: null,
		})
		expect(feeChange.apply).not.toHaveBeenCalled()
		expect(JSON.parse(result.content[0].text)).toEqual({ dryRun: true, items: [] })
	})

	it("applies a fee change as the operator from MCP and clears the public site's events", async () => {
		feeChange.apply.mockResolvedValue({ items: [] })
		await run("change_season_fee", {
			season: 2027,
			feeType: "3",
			fromAmount: 14,
			toAmount: 15,
			apply: true,
		})
		expect(feeChange.apply).toHaveBeenCalledWith(expect.objectContaining({ feeTypeId: 3 }), {
			actorId: 7,
			client: "mcp",
		})
		expect(publicSite.revalidate).toHaveBeenCalledWith(["events"])
	})

	it("returns a refusal from the API as a tool error", async () => {
		readiness.forEvent.mockRejectedValue(new ConflictException("Event changed"))
		const result = await run("get_event_readiness", { eventId: 1 })
		expect(result).toMatchObject({ isError: true })
		expect(result.content[0].text).toContain("Event changed")
	})

	it("names an event's warnings when asked to dismiss one it doesn't have", async () => {
		readiness.forEvent.mockResolvedValue({
			findings: [{ severity: "warning", code: "fee-differs", subject: "3", dismissed: false }],
		})
		const result = await run("dismiss_readiness_warning", { eventId: 1, code: "nope" })
		expect(result).toMatchObject({ isError: true })
		expect(result.content[0].text).toContain("fee-differs 3")
		expect(readiness.dismiss).not.toHaveBeenCalled()
	})

	it("previews a file's tags without apply, and sets them as the operator from MCP", async () => {
		library.file.mockResolvedValue({
			id: 5,
			name: "Minutes.pdf",
			tags: [{ id: 1, name: "minutes" }],
		})
		const preview = await run(
			"set_library_file_tags",
			{ fileId: 5, tags: ["minutes", "2026"] },
			board,
		)
		expect(JSON.parse(preview.content[0].text)).toEqual({
			dryRun: true,
			file: { id: 5, name: "Minutes.pdf" },
			before: ["minutes"],
			after: ["minutes", "2026"],
		})
		expect(library.setFileTags).not.toHaveBeenCalled()

		library.setFileTags.mockResolvedValue([])
		await run("set_library_file_tags", { fileId: 5, tags: ["2026"], apply: true }, board)
		expect(library.setFileTags).toHaveBeenCalledWith(
			{ user: board.user, audit: { actorId: 7, client: "mcp" } },
			5,
			{ names: ["2026"] },
		)
	})

	it("refuses a folder change from a Board member who isn't a document admin, even as a dry run", async () => {
		const result = await run("create_library_folder", { name: "2027" }, board)
		expect(result).toMatchObject({ isError: true })
		expect(result.content[0].text).toContain("document admins")
		expect(library.contents).not.toHaveBeenCalled()
	})

	it("previews and moves a file to the library root for a document admin", async () => {
		library.file.mockResolvedValue({ id: 5, name: "Minutes.pdf", folderId: 9 })
		const preview = await run("update_library_file", { fileId: 5, folderId: "root" }, docAdmin)
		expect(JSON.parse(preview.content[0].text)).toMatchObject({
			dryRun: true,
			before: { name: "Minutes.pdf", folderId: 9 },
			after: { name: "Minutes.pdf", folderId: null },
		})
		expect(library.updateFile).not.toHaveBeenCalled()

		library.updateFile.mockResolvedValue({})
		await run("update_library_file", { fileId: 5, folderId: "root", apply: true }, docAdmin)
		expect(library.updateFile).toHaveBeenCalledWith(expect.anything(), 5, { folderId: null })
	})

	it("passes bulk changes to the service as a dry run unless apply", async () => {
		library.moveFiles.mockResolvedValue({ dryRun: true, count: 2, changes: [] })
		await run("move_library_files", { fileIds: [5, 6], folderId: "root" }, docAdmin)
		expect(library.moveFiles).toHaveBeenCalledWith(expect.anything(), {
			fileIds: [5, 6],
			folderId: null,
			dryRun: true,
		})

		await run("delete_library_files", { fileIds: [5], apply: true }, docAdmin)
		expect(library.deleteFiles).toHaveBeenCalledWith(expect.anything(), {
			fileIds: [5],
			dryRun: false,
		})

		await run("tag_library_files", { fileIds: [5], add: ["2026"] }, board)
		expect(library.updateFilesTags).toHaveBeenCalledWith(expect.anything(), {
			fileIds: [5],
			add: ["2026"],
			remove: [],
			dryRun: true,
		})
	})

	it("keeps bulk move and delete for document admins, and refuses a tag change with no tags", async () => {
		for (const name of ["move_library_files", "delete_library_files"]) {
			const result = await run(name, { fileIds: [5], folderId: "root" }, board)
			expect(result).toMatchObject({ isError: true })
		}
		expect(library.moveFiles).not.toHaveBeenCalled()
		expect(library.deleteFiles).not.toHaveBeenCalled()

		const empty = await run("tag_library_files", { fileIds: [5] }, board)
		expect(empty.content[0].text).toContain("Give tags to add")
	})

	it("links to a file's current version when no version is given", async () => {
		library.file.mockResolvedValue({ id: 5, version: 3 })
		library.versionUrl.mockResolvedValue({ url: "https://s3/x" })
		await run("get_library_download_url", { fileId: 5 }, board)
		expect(library.versionUrl).toHaveBeenCalledWith(board.user, 5, 3, "attachment")
	})

	describe("pre-event preparation", () => {
		const text = (result: { content: { text: string }[] }) =>
			JSON.parse(result.content[0].text) as Record<string, unknown>

		it("is for Event Admins only", () => {
			const names = (u: AuthUser) => tools.forUser(u).map((t) => t.name)
			expect(names(user(["Event Admin"]))).toEqual(
				expect.arrayContaining([
					"get_event_preparation",
					"sync_golf_genius_event",
					"sync_golf_genius_roster",
					"import_golf_genius_tee_sheet",
					"get_golf_genius_run",
				]),
			)
			expect(names(user(["Club Admin"]))).not.toContain("sync_golf_genius_roster")
		})

		it("reads the checklist, live only when asked", async () => {
			preparation.forEvent.mockResolvedValue({ eventId: 721, steps: [] })

			await run("get_event_preparation", { eventId: 721 })
			await run("get_event_preparation", { eventId: 721, live: true })

			expect(preparation.forEvent).toHaveBeenNthCalledWith(1, 721, { live: false })
			expect(preparation.forEvent).toHaveBeenNthCalledWith(2, 721, { live: true })
		})

		it("previews a roster sync with its plan id, and applies only that plan", async () => {
			rosterExport.previewRosterSync.mockResolvedValue({
				eventId: 721,
				planId: "plan-abc",
				add: [{ slotId: 1, name: "Pat Smith" }],
				update: [],
				remove: [{ memberId: "m3", name: "Sam Dropped" }],
				unchanged: 7,
			})
			golfGeniusJobs.start.mockResolvedValue("run-9")

			const preview = text(await run("sync_golf_genius_roster", { eventId: 721 }))
			expect(preview).toMatchObject({ dryRun: true, planId: "plan-abc" })
			expect(golfGeniusJobs.start).not.toHaveBeenCalled()

			const refused = await run("sync_golf_genius_roster", { eventId: 721, apply: true })
			expect(refused).toMatchObject({ isError: true })
			expect(golfGeniusJobs.start).not.toHaveBeenCalled()

			const applied = text(
				await run("sync_golf_genius_roster", { eventId: 721, planId: "plan-abc", apply: true }),
			)
			expect(applied).toEqual({ runId: "run-9" })
			expect(golfGeniusJobs.start).toHaveBeenCalledWith(721, "export-roster", {
				planId: "plan-abc",
			})
		})

		it("syncs the event and imports the tee sheet only with apply", async () => {
			preparation.forEvent.mockResolvedValue({
				steps: [
					{ key: "link", detail: "Linked, 1 round." },
					{
						key: "import-teesheet",
						detail: "8 players in groups.",
						doneAt: "2026-12-03T22:43:00Z",
					},
				],
			})
			golfGeniusJobs.syncEvent.mockResolvedValue({ rounds: 1 })
			golfGeniusJobs.start.mockResolvedValue("run-3")

			expect(text(await run("sync_golf_genius_event", { eventId: 721 }))).toMatchObject({
				dryRun: true,
				now: "Linked, 1 round.",
			})
			expect(text(await run("import_golf_genius_tee_sheet", { eventId: 721 }))).toMatchObject({
				dryRun: true,
				lastImported: "2026-12-03T22:43:00Z",
			})
			expect(golfGeniusJobs.syncEvent).not.toHaveBeenCalled()
			expect(golfGeniusJobs.start).not.toHaveBeenCalled()

			await run("sync_golf_genius_event", { eventId: 721, apply: true })
			const started = text(await run("import_golf_genius_tee_sheet", { eventId: 721, apply: true }))

			expect(golfGeniusJobs.syncEvent).toHaveBeenCalledWith(721)
			expect(started).toEqual({ runId: "run-3" })
			expect(golfGeniusJobs.start).toHaveBeenCalledWith(721, "import-teesheet")
		})

		it("reports a run with its result parsed", async () => {
			golfGeniusJobs.run.mockResolvedValue({
				runId: "11111111-1111-4111-8111-111111111111",
				actionName: "Export Roster",
				status: "complete",
				progress: { processedPlayers: 13, totalPlayers: 13 },
				actionDate: "2026-12-03T21:47:00Z",
				finishedAt: "2026-12-03T21:47:20Z",
				details: '{"created":8,"removed":5,"errors":[]}',
			})

			const result = text(
				await run("get_golf_genius_run", { runId: "11111111-1111-4111-8111-111111111111" }),
			)

			expect(result).toMatchObject({
				action: "Export Roster",
				status: "complete",
				result: { created: 8, removed: 5, errors: [] },
			})
		})
	})

	describe("results and closeout", () => {
		const text = (result: { content: { text: string }[] }) =>
			JSON.parse(result.content[0].text) as Record<string, unknown>
		const state = {
			eventId: 721,
			applies: true,
			closed: false,
			pendingPayouts: 12,
			steps: [
				{ key: "import-scores", title: "Import Scores", state: "done" },
				{ key: "import-results", title: "Import Results", state: "todo" },
				{ key: "import-champions", title: "Import Champions", state: "todo" },
				{ key: "close", title: "Close Event", state: "todo" },
			],
		}

		beforeEach(() => closeout.forEvent.mockResolvedValue(state))

		it("is for Event Admins only", () => {
			const names = (u: AuthUser) => tools.forUser(u).map((t) => t.name)
			const closeoutTools = [
				"get_event_closeout",
				"import_golf_genius_results",
				"close_event",
				"get_event_results",
				"get_event_points",
				"list_low_scores",
				"list_champions",
				"post_results_pdf",
			]
			expect(names(user(["Event Admin"]))).toEqual(expect.arrayContaining(closeoutTools))
			expect(names(user(["Club Admin"]))).not.toContain("close_event")
		})

		it("previews an import, and refuses one that doesn't apply", async () => {
			expect(
				text(await run("import_golf_genius_results", { eventId: 721, import: "results" })),
			).toMatchObject({ dryRun: true, wouldImport: "Import Results" })

			const refused = await run("import_golf_genius_results", { eventId: 721, import: "points" })
			expect(refused).toMatchObject({ isError: true })
			expect(golfGeniusJobs.start).not.toHaveBeenCalled()
		})

		it("starts a job for scores, points, and results, and runs low scores and champions at once", async () => {
			golfGeniusJobs.start.mockResolvedValue("run-5")
			golfGeniusJobs.importChampions.mockResolvedValue({ championsCreated: 28, errors: [] })

			expect(
				text(
					await run("import_golf_genius_results", {
						eventId: 721,
						import: "results",
						apply: true,
					}),
				),
			).toEqual({ runId: "run-5" })
			expect(golfGeniusJobs.start).toHaveBeenCalledWith(721, "import-results")

			expect(
				text(
					await run("import_golf_genius_results", {
						eventId: 721,
						import: "champions",
						apply: true,
					}),
				),
			).toEqual({ championsCreated: 28, errors: [] })
			expect(golfGeniusJobs.importChampions).toHaveBeenCalledWith(721)
		})

		it("previews closing with what it would confirm, and closes with apply", async () => {
			closeout.close.mockResolvedValue({ ...state, closed: true })

			expect(text(await run("close_event", { eventId: 721 }))).toEqual({
				dryRun: true,
				closed: false,
				wouldConfirm: 12,
				warnings: [],
			})
			expect(closeout.close).not.toHaveBeenCalled()

			await run("close_event", { eventId: 721, apply: true })
			expect(closeout.close).toHaveBeenCalledWith(721, ctx.audit)
		})

		it("previews the results PDF's pages, refuses an event it isn't made for, and posts with apply", async () => {
			resultsPdf.layout.mockResolvedValueOnce({
				title: "May 13, 2026 - Individual LG/LN Results",
				courses: [
					{
						course: "East",
						scoring: [{ gross: { name: "Gross LG/LN - East" }, net: { name: "Net LG/LN - East" } }],
						skins: [],
						proxies: [{ name: "3 East Proxy" }],
					},
				],
			})
			expect(text(await run("post_results_pdf", { eventId: 679 }))).toEqual({
				dryRun: true,
				title: "May 13, 2026 - Individual LG/LN Results",
				pages: [
					{
						course: "East",
						results: ["Gross LG/LN - East", "Net LG/LN - East"],
						skins: [],
						proxies: ["3 East Proxy"],
					},
				],
			})

			resultsPdf.layout.mockResolvedValueOnce({
				reason: "Results PDFs are made for weeknight events only.",
			})
			expect(await run("post_results_pdf", { eventId: 704 })).toMatchObject({ isError: true })
			expect(resultsPdf.post).not.toHaveBeenCalled()

			await run("post_results_pdf", { eventId: 679, apply: true })
			expect(resultsPdf.post).toHaveBeenCalledWith({ user: ctx.user, audit: ctx.audit }, 679)
		})

		it("reads results, points, low scores, and champions", async () => {
			reports.getEventResultsReport.mockResolvedValue({
				eventName: "Individual LG/LN",
				sections: [{ title: "Net" }],
				emptyRow: {},
			})
			reports.getPointsReport.mockResolvedValue([{ fullName: "Pat Smith", points: 25 }])
			closeout.lowScores.mockResolvedValue([])
			closeout.champions.mockResolvedValue([])

			expect(text(await run("get_event_results", { eventId: 721 }))).toEqual({
				eventName: "Individual LG/LN",
				sections: [{ title: "Net" }],
			})
			await run("get_event_points", { eventId: 721 })
			await run("list_low_scores", { season: 2026 })
			await run("list_champions", { eventId: 721 })

			expect(reports.getPointsReport).toHaveBeenCalledWith(721)
			expect(closeout.lowScores).toHaveBeenCalledWith(2026)
			expect(closeout.champions).toHaveBeenCalledWith({ season: undefined, eventId: 721 })
		})
	})

	describe("reports", () => {
		const text = (result: { content: { text: string }[] }) =>
			JSON.parse(result.content[0].text) as unknown

		it("keeps the membership report for Club Admins and the rest for Event Admins", () => {
			const names = (u: AuthUser) => tools.forUser(u).map((t) => t.name)
			expect(names(user(["Event Admin"]))).toContain("get_season_payments")
			expect(names(user(["Event Admin"]))).not.toContain("get_membership_report")
			expect(names(user(["Club Admin"]))).toContain("get_membership_report")
			expect(names(user(["Club Admin"]))).not.toContain("get_event_payments")
		})

		it("pages a report's rows, and searches their values but not their field names", async () => {
			reports.getPaymentReport.mockResolvedValue(
				Array.from({ length: 30 }, (_, i) => ({
					paymentId: i + 1,
					userName: "Sam Jones",
					details: [{ player: i === 4 ? "Pat Smith" : "", eventFee: "Skins", isPaid: true }],
					refunds: [{ refundCode: `re_${i + 1}x`, confirmed: true }],
				})),
			)
			const second = await run("get_event_payments", { eventId: 721, page: 2 })
			expect(text(second)).toMatchObject({ total: 30, page: 2, pageSize: 25 })
			expect((text(second) as { items: unknown[] }).items).toHaveLength(5)

			const found = await run("get_event_payments", { eventId: 721, search: "pat" })
			expect(text(found)).toMatchObject({ total: 1, items: [{ paymentId: 5 }] })
			const refunded = await run("get_event_payments", { eventId: 721, search: "RE_7x" })
			expect(text(refunded)).toMatchObject({ total: 1, items: [{ paymentId: 7 }] })
			for (const search of ["userName", "eventFee", "isPaid", "refundCode"]) {
				const none = await run("get_event_payments", { eventId: 721, search })
				expect(text(none)).toMatchObject({ total: 0, items: [] })
			}
		})

		it("leaves the finance report's entries out unless asked", async () => {
			const line = { label: "Skins", amount: 5 }
			const report = {
				eventId: 721,
				sections: [{ title: "Collected", lines: [{ ...line, entries: [{ name: "Pat" }] }] }],
				warnings: ["Check"],
			}
			reports.getFinanceReport.mockResolvedValue(report)
			expect(text(await run("get_event_finances", { eventId: 721 }))).toEqual({
				...report,
				sections: [{ title: "Collected", lines: [line] }],
			})
			expect(text(await run("get_event_finances", { eventId: 721, entries: true }))).toEqual(report)
		})
	})

	describe("event player management", () => {
		const text = (result: { content: { text: string }[] }) =>
			JSON.parse(result.content[0].text) as unknown
		it("is for Event Admins only", () => {
			const names = (u: AuthUser) => tools.forUser(u).map((t) => t.name)
			const playerTools = [
				"add_event_players",
				"list_event_players",
				"get_event_group",
				"list_open_spots",
				"drop_players",
				"move_players",
				"replace_player",
				"swap_players",
				"set_group_notes",
			]
			expect(names(user(["Event Admin"]))).toEqual(expect.arrayContaining(playerTools))
			expect(names(user(["Club Admin"]))).not.toContain("drop_players")
		})

		it("previews a drop without apply, then drops as the operator from MCP", async () => {
			const plan = { registrationId: 9, players: ["Ann Lee"], refunds: [], refundTotal: 0 }
			eventPlayers.planDrop.mockResolvedValue(plan)
			eventPlayers.drop.mockResolvedValue({ droppedCount: 1, refunds: [] })
			const args = { eventId: 721, registrationId: 9, slotIds: [5], refundFeeIds: [11] }

			expect(text(await run("drop_players", args))).toEqual({ dryRun: true, ...plan })
			expect(eventPlayers.drop).not.toHaveBeenCalled()

			await run("drop_players", { ...args, apply: true })
			expect(eventPlayers.drop).toHaveBeenCalledWith(
				721,
				9,
				{ slotIds: [5], refundFeeIds: [11] },
				{ kind: "admin", audit: ctx.audit },
			)
			expect(publicSite.revalidate).toHaveBeenCalledWith(["events", "event-slots-721"])
		})

		it("refuses a slot given twice before calling the service", () => {
			for (const name of ["drop_players", "move_players"]) {
				const parsed = byName(name).inputSchema!.safeParse({
					eventId: 721,
					registrationId: 9,
					slotIds: [5, 5],
					holeId: 3,
					startingOrder: 1,
				})
				expect(parsed.success).toBe(false)
			}
			expect(eventPlayers.planDrop).not.toHaveBeenCalled()
			expect(eventPlayers.planMove).not.toHaveBeenCalled()
		})

		it("previews an add, then adds signed up by the operator", async () => {
			eventPlayers.planAdd.mockResolvedValue({ registeredTo: "Ann Lee" })
			eventPlayers.add.mockResolvedValue({ registrationId: 60, paymentId: 9 })
			const args = { eventId: 721, players: [{ playerId: 11 }], collectPayment: false }

			expect(text(await run("add_event_players", args))).toEqual({
				dryRun: true,
				registeredTo: "Ann Lee",
			})
			expect(eventPlayers.add).not.toHaveBeenCalled()

			await run("add_event_players", { ...args, notes: "  ", apply: true })
			expect(eventPlayers.add).toHaveBeenCalledWith(
				721,
				{
					players: [{ playerId: 11, feeIds: [] }],
					collectPayment: false,
					expiresHours: 24,
					notes: null,
				},
				{ audit: ctx.audit, signedUpBy: `${ctx.user.firstName} ${ctx.user.lastName}` },
			)
		})

		it("swaps only with apply", async () => {
			eventPlayers.planSwap.mockResolvedValue({ playerA: {}, playerB: {} })

			await run("swap_players", { eventId: 721, slotAId: 1, slotBId: 2 })
			expect(eventPlayers.swap).not.toHaveBeenCalled()

			await run("swap_players", { eventId: 721, slotAId: 1, slotBId: 2, apply: true })
			expect(eventPlayers.swap).toHaveBeenCalledWith(721, { slotAId: 1, slotBId: 2 }, ctx.audit)
		})

		it("previews notes as before and after, and clears blank notes", async () => {
			eventPlayers.group.mockResolvedValue({ notes: "Cart" })

			expect(
				text(await run("set_group_notes", { eventId: 721, registrationId: 9, notes: "  " })),
			).toEqual({ dryRun: true, registrationId: 9, before: "Cart", after: null })

			await run("set_group_notes", { eventId: 721, registrationId: 9, notes: "Walk", apply: true })
			expect(eventPlayers.updateNotes).toHaveBeenCalledWith(721, 9, "Walk", ctx.audit)
		})
	})

	describe("club content", () => {
		const clubAdmin: ToolContext = {
			user: user(["Club Admin"]),
			audit: { actorId: 7, client: "mcp" },
		}

		it("previews a document change, then applies it through the service", async () => {
			documents.get.mockResolvedValue({
				id: 4,
				title: "Old",
				documentType: "O",
				year: 2026,
				event: null,
			})

			const preview = await run("update_document", { documentId: 4, title: "New" }, clubAdmin)
			expect(JSON.parse(preview.content[0].text)).toEqual({
				dryRun: true,
				documentId: 4,
				before: { title: "Old", documentType: "O", year: 2026, eventId: null },
				after: { title: "New", documentType: "O", year: 2026, eventId: null },
			})
			expect(documents.update).not.toHaveBeenCalled()

			await run("update_document", { documentId: 4, title: "New", apply: true }, clubAdmin)
			expect(documents.update).toHaveBeenCalledWith(4, { title: "New" }, undefined, clubAdmin.audit)
		})

		it("fills an empty club document code and replaces a filled one", async () => {
			documents.slot.mockImplementation((code: string) =>
				Promise.resolve(
					code === "CUP"
						? { code: "CUP", staticDocumentId: 9, document: { id: 1 } }
						: { code: "BYLAW", staticDocumentId: null, document: null },
				),
			)

			await run("set_club_document", { code: "BYLAW", documentId: 5, apply: true }, clubAdmin)
			await run("set_club_document", { code: "CUP", documentId: 6, apply: true }, clubAdmin)

			expect(documents.createStatic).toHaveBeenCalledWith(
				{ code: "BYLAW", documentId: 5 },
				clubAdmin.audit,
			)
			expect(documents.updateStatic).toHaveBeenCalledWith(9, { documentId: 6 }, clubAdmin.audit)
		})

		it("refuses an unknown club document code", async () => {
			documents.slot.mockRejectedValue(new Error("not found"))
			documents.codes.mockResolvedValue([{ code: "BYLAW" }])

			const result = await run("set_club_document", { code: "NOPE", documentId: 5 }, clubAdmin)

			expect(result).toMatchObject({ isError: true })
			expect(result.content[0].text).toContain("Codes: BYLAW")
		})

		it("previews a page content change with its key, then applies it", async () => {
			content.pageContent.mockResolvedValue({
				id: 3,
				key: "membership",
				title: "Membership",
				content: "Old",
			})

			const preview = await run(
				"update_page_content",
				{ pageContentId: 3, content: "New" },
				clubAdmin,
			)
			expect(JSON.parse(preview.content[0].text)).toEqual({
				dryRun: true,
				pageContentId: 3,
				key: "membership",
				before: { title: "Membership", content: "Old" },
				after: { title: "Membership", content: "New" },
			})
			expect(content.updatePageContent).not.toHaveBeenCalled()

			await run("update_page_content", { pageContentId: 3, title: null, apply: true }, clubAdmin)
			expect(content.updatePageContent).toHaveBeenCalledWith(3, { title: null }, clubAdmin.audit)
		})

		it("renames a club document code", async () => {
			documents.slot.mockResolvedValue({ code: "CUP", displayName: "Dam Cup", location: "Dam Cup" })

			const preview = await run(
				"update_club_document_code",
				{ code: "CUP", displayName: "Dam Cup Rules" },
				clubAdmin,
			)
			expect(JSON.parse(preview.content[0].text)).toMatchObject({
				after: { displayName: "Dam Cup Rules", location: "Dam Cup" },
			})

			await run(
				"update_club_document_code",
				{ code: "CUP", location: "Home", apply: true },
				clubAdmin,
			)
			expect(documents.updateCode).toHaveBeenCalledWith(
				"CUP",
				{ location: "Home" },
				clubAdmin.audit,
			)
		})

		it("lists contact messages for Club Admins only", async () => {
			content.contactMessages.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 25 })

			await run("list_contact_messages", { search: "join" }, clubAdmin)

			expect(content.contactMessages).toHaveBeenCalledWith(
				{ q: "join" },
				{ page: 1, pageSize: 25, offset: 0 },
			)
			expect(tools.forUser(user(["Event Admin"])).map((t) => t.name)).not.toContain(
				"list_contact_messages",
			)
		})

		it("reports a tag in use as refused in the dry run", async () => {
			photos.tag.mockResolvedValue({ id: 2, name: "Opener", photos: 3, documents: 0, events: 1 })

			const result = await run("delete_tag", { tagId: 2 }, clubAdmin)

			expect(JSON.parse(result.content[0].text)).toMatchObject({
				dryRun: true,
				refused: "The tag is in use",
			})
			expect(photos.deleteTag).not.toHaveBeenCalled()
		})
	})

	describe("club records", () => {
		const clubAdmin: ToolContext = {
			user: user(["Club Admin"]),
			audit: { actorId: 7, client: "mcp" },
		}
		const parsed = (result: { content: { text: string }[] }) =>
			JSON.parse(result.content[0].text) as unknown

		it("adds an ace only with apply, and changes only the fields given", async () => {
			const preview = await run(
				"save_ace",
				{ season: 2026, holeName: "East 7", playerId: 12 },
				clubAdmin,
			)
			expect(parsed(preview)).toEqual({
				dryRun: true,
				wouldAdd: { season: 2026, holeName: "East 7", playerId: 12 },
			})
			expect(records.createAce).not.toHaveBeenCalled()

			await run("save_ace", { aceId: 3, holeName: "East 8", apply: true }, clubAdmin)
			expect(records.updateAce).toHaveBeenCalledWith(3, { holeName: "East 8" }, clubAdmin.audit)
		})

		it("previews a Dam Cup result for a season that already has one as refused", async () => {
			records.damCupForSeason.mockResolvedValue({ id: 9, season: 2026 })

			const result = await run(
				"save_dam_cup",
				{ season: 2026, goodGuys: 30, badGuys: 34, site: "x" },
				clubAdmin,
			)

			expect(parsed(result)).toMatchObject({
				dryRun: true,
				refused: "2026 already has a result (damCupId 9)",
			})
			expect(records.createDamCup).not.toHaveBeenCalled()
		})

		it("finds players by name with their ids", async () => {
			players.searchPlayers.mockResolvedValue([
				{
					id: 12,
					firstName: "Ace",
					lastName: "Maker",
					email: "a@example.com",
					ghin: "123",
					isMember: true,
				},
			])

			const result = await run("find_players", { search: "mak" }, clubAdmin)

			expect(players.searchPlayers).toHaveBeenCalledWith({ searchText: "mak" })
			expect(parsed(result)).toEqual([
				{
					id: 12,
					firstName: "Ace",
					lastName: "Maker",
					email: "a@example.com",
					ghin: "123",
					isMember: true,
				},
			])
		})

		it("keeps the record tools from Event Admins, apart from the player lookup", () => {
			const names = tools.forUser(user(["Event Admin"])).map((t) => t.name)
			expect(names).toContain("find_players")
			expect(names).not.toContain("save_ace")
		})
	})

	describe("fee types and policies", () => {
		const eventAdmin: ToolContext = {
			user: user(["Event Admin"]),
			audit: { actorId: 7, client: "mcp" },
		}
		const clubAdmin: ToolContext = {
			user: user(["Club Admin"]),
			audit: { actorId: 7, client: "mcp" },
		}
		const parsed = (result: { content: { text: string }[] }) =>
			JSON.parse(result.content[0].text) as unknown

		it("keeps fee types for Event Admins and policies for Club Admins", () => {
			const eventTools = tools.forUser(eventAdmin.user).map((t) => t.name)
			const clubTools = tools.forUser(clubAdmin.user).map((t) => t.name)
			expect(eventTools).toContain("save_fee_type")
			expect(eventTools).not.toContain("save_policy")
			expect(clubTools).toContain("save_policy")
			expect(clubTools).not.toContain("save_fee_type")
		})

		it("previews a fee type change with how many event fees use it", async () => {
			feeTypes.get.mockResolvedValue({
				id: 9,
				name: "Cart Fee",
				code: "C",
				payout: "Credit",
				restriction: "None",
				eventFees: 205,
			})

			const result = await run("save_fee_type", { feeTypeId: 9, name: "Cart" }, eventAdmin)

			expect(parsed(result)).toMatchObject({
				dryRun: true,
				usedByEventFees: 205,
				before: { name: "Cart Fee" },
				after: { name: "Cart", code: "C" },
			})
			expect(feeTypes.update).not.toHaveBeenCalled()
		})

		it("changes a policy's text with apply", async () => {
			await run("save_policy", { policyId: 4, description: "New **text**", apply: true }, clubAdmin)

			expect(policies.update).toHaveBeenCalledWith(
				4,
				{ description: "New **text**" },
				clubAdmin.audit,
			)
		})
	})

	describe("paging", () => {
		const clubAdmin: ToolContext = {
			user: user(["Club Admin"]),
			audit: { actorId: 7, client: "mcp" },
		}

		it("passes the search and page to a list tool, with defaults", async () => {
			await run("list_aces", { search: "finley", season: 2026, page: 2 }, clubAdmin)
			await run("list_board_members", {}, clubAdmin)

			expect(records.aces).toHaveBeenCalledWith(
				{ q: "finley", season: 2026 },
				{ page: 2, pageSize: 25, offset: 25 },
			)
		})

		it("refuses a page size that isn't offered", () => {
			const t = byName("list_aces")
			expect(() => t.inputSchema!.parse({ pageSize: 30 })).toThrow()
		})
	})
})
