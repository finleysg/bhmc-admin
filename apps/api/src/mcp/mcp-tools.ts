import { z } from "zod"

import { HttpException, Inject, Injectable, Logger } from "@nestjs/common"
import type { McpServer } from "@modelcontextprotocol/server"
import { hasAdminRole, sameLibraryName } from "@repo/domain/functions"
import {
	LIBRARY_MAX_BULK_FILES,
	type AuthUser,
	type EventReadiness,
	type EventTypeValue,
	type RollForwardEventInput,
} from "@repo/domain/types"

import { toCurrentUser } from "../auth"
import { searchTerm } from "../common"
import { CloseoutService, ResultsPdfService } from "../closeout"
import { EventSetupService } from "../events/setup/event-setup.service"
import { SeasonFeeChangeService } from "../events/setup/season-fee-change.service"
import { SeasonRollForwardService } from "../events/setup/season-roll-forward.service"
import { EVENTS_TAG, PublicSiteService } from "../public-site"
import { GolfGeniusJobsService } from "../golfgenius/services/golf-genius-jobs.service"
import { RosterExportService } from "../golfgenius/services/roster-export.service"
import { PreparationService, ReadinessService, summarize } from "../readiness"
import { isDocumentAdmin, LibraryService } from "../library"
import type { LibraryActor } from "../library/library.service"
import { InspectorService } from "../registration/inspector/inspector.service"
import { ContentService } from "../content"
import { DocumentsService } from "../documents"
import { DirectPaymentsService } from "../direct-payments"
import { PayoutsService } from "../payouts"
import { PhotosService } from "../photos"
import { FeeTypesService, PoliciesService, RecordsService } from "../records"
import { EventPlayerService, PlayerService } from "../registration"
import { ReportsService } from "../reports"

import { directPaymentTools } from "./direct-payment-tools"
import { closeoutTools } from "./closeout-tools"
import { clubTools } from "./club-tools"
import { golfGeniusTools } from "./golf-genius-tools"
import { payoutTools } from "./payout-tools"
import { playerTools } from "./player-tools"
import { recordTools } from "./record-tools"
import { reportTools } from "./report-tools"

import {
	apply,
	APPLY_NOTE,
	id,
	listInput,
	pagingOf,
	READ,
	tool,
	ToolError,
	WRITE,
	type McpTool,
	type ToolContext,
} from "./mcp-tool"

export { ToolError, type McpTool, type ToolContext } from "./mcp-tool"

const season = z.number().int().min(2000).max(2100)
const folderRef = z
	.union([z.literal("root"), id])
	.describe('A folder id from list_library_folders, or "root" for the top of the library')
const folderOf = (ref: "root" | number): number | null => (ref === "root" ? null : ref)
const bulkFileIds = z
	.array(id)
	.min(1)
	.max(LIBRARY_MAX_BULK_FILES)
	.describe(
		`File ids from list_library_folder or search_library (at most ${LIBRARY_MAX_BULK_FILES})`,
	)
const actor = (ctx: ToolContext): LibraryActor => ({ user: ctx.user, audit: ctx.audit })

/**
 * The admin tools agents can use through MCP: the same operations as the bhmc CLI, calling
 * the same services as the admin API's endpoints. Changes are audited with client "mcp".
 */
@Injectable()
export class McpTools {
	private readonly logger = new Logger(McpTools.name)
	readonly all: McpTool[]

	constructor(
		@Inject(ReadinessService) private readonly readiness: ReadinessService,
		@Inject(InspectorService) private readonly inspector: InspectorService,
		@Inject(SeasonRollForwardService) private readonly rollForward: SeasonRollForwardService,
		@Inject(SeasonFeeChangeService) private readonly feeChange: SeasonFeeChangeService,
		@Inject(EventSetupService) private readonly eventSetup: EventSetupService,
		@Inject(PublicSiteService) private readonly publicSite: PublicSiteService,
		@Inject(LibraryService) private readonly library: LibraryService,
		@Inject(ContentService) private readonly content: ContentService,
		@Inject(DocumentsService) private readonly documents: DocumentsService,
		@Inject(PhotosService) private readonly photos: PhotosService,
		@Inject(RecordsService) private readonly records: RecordsService,
		@Inject(PlayerService) private readonly players: PlayerService,
		@Inject(FeeTypesService) private readonly feeTypes: FeeTypesService,
		@Inject(PoliciesService) private readonly policies: PoliciesService,
		@Inject(PreparationService) private readonly preparation: PreparationService,
		@Inject(GolfGeniusJobsService) private readonly golfGeniusJobs: GolfGeniusJobsService,
		@Inject(RosterExportService) private readonly rosterExport: RosterExportService,
		@Inject(CloseoutService) private readonly closeout: CloseoutService,
		@Inject(ReportsService) private readonly reports: ReportsService,
		@Inject(ResultsPdfService) private readonly resultsPdf: ResultsPdfService,
		@Inject(EventPlayerService) private readonly eventPlayers: EventPlayerService,
		@Inject(PayoutsService) private readonly payouts: PayoutsService,
		@Inject(DirectPaymentsService) private readonly directPayments: DirectPaymentsService,
	) {
		this.all = this.define()
	}

	/** The tools the user's roles allow. */
	forUser(user: AuthUser): McpTool[] {
		return this.all.filter((t) => t.roles.length === 0 || hasAdminRole(user, t.roles))
	}

	/** Registers the user's tools on a server created for one request. */
	register(server: McpServer, ctx: ToolContext): void {
		for (const t of this.forUser(ctx.user)) {
			server.registerTool(
				t.name,
				{
					title: t.title,
					description: t.description,
					annotations: t.annotations,
					...(t.inputSchema ? { inputSchema: t.inputSchema } : {}),
				},
				async (args: unknown) => this.call(t, args, ctx),
			)
		}
	}

	/** Runs a tool and shapes its result (or refusal) for the agent. */
	async call(t: McpTool, args: unknown, ctx: ToolContext) {
		try {
			const result = await t.run(args as never, ctx)
			return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }] }
		} catch (error) {
			let message: string
			if (error instanceof ToolError) {
				message = error.message
			} else if (error instanceof HttpException) {
				const response = error.getResponse()
				message = typeof response === "string" ? response : JSON.stringify(response)
			} else {
				this.logger.error(`Tool ${t.name} failed`, error)
				message = "The tool failed unexpectedly. The error has been logged."
			}
			return { isError: true, content: [{ type: "text" as const, text: message }] }
		}
	}

	private define(): McpTool[] {
		return [
			tool({
				name: "whoami",
				title: "Who am I",
				description: "The signed-in operator and the admin roles they hold.",
				roles: [],
				annotations: READ,
				run: (_args, ctx) => Promise.resolve(toCurrentUser(ctx.user)),
			}),

			tool({
				name: "get_event_readiness",
				title: "Event readiness",
				description:
					"Ready to Open Registration for one event: each finding (blocking or warning) with what is wrong, why it matters, and how to fix it.",
				roles: ["event-admin"],
				annotations: READ,
				inputSchema: z.object({ eventId: id }),
				run: ({ eventId }) => this.readiness.forEvent(eventId),
			}),

			tool({
				name: "get_season_readiness",
				title: "Season readiness",
				description:
					"A red/yellow/green Ready to Open Registration summary of every event in a season.",
				roles: ["event-admin"],
				annotations: READ,
				inputSchema: z.object({ season }),
				run: async ({ season }) => (await this.readiness.forSeason(season)).map(summarize),
			}),

			tool({
				name: "dismiss_readiness_warning",
				title: "Dismiss a readiness warning",
				description:
					"Accepts a readiness warning for an event so it no longer counts against readiness. Blocking findings can't be dismissed." +
					APPLY_NOTE,
				roles: ["event-admin"],
				annotations: WRITE,
				inputSchema: z.object({
					eventId: id,
					code: z.string().describe("The warning's code, from get_event_readiness"),
					subject: z
						.string()
						.default("")
						.describe("The warning's subject, from get_event_readiness"),
					apply,
				}),
				run: async (args, ctx) => {
					const finding = await this.findWarning(args.eventId, args.code, args.subject)
					if (finding.dismissed) return { dryRun: !args.apply, alreadyDismissed: true, finding }
					if (!args.apply) return { dryRun: true, wouldDismiss: finding }
					return this.readiness.dismiss(args.eventId, args.code, args.subject, ctx.audit)
				},
			}),

			tool({
				name: "restore_readiness_warning",
				title: "Restore a readiness warning",
				description: "Brings back a dismissed readiness warning for an event." + APPLY_NOTE,
				roles: ["event-admin"],
				annotations: WRITE,
				inputSchema: z.object({
					eventId: id,
					code: z.string(),
					subject: z.string().default(""),
					apply,
				}),
				run: async (args, ctx) => {
					const finding = await this.findWarning(args.eventId, args.code, args.subject)
					if (!finding.dismissed) return { dryRun: !args.apply, notDismissed: true, finding }
					if (!args.apply) return { dryRun: true, wouldRestore: finding }
					return this.readiness.restore(args.eventId, args.code, args.subject, ctx.audit)
				},
			}),

			tool({
				name: "search_registrations",
				title: "Search an event's registrations",
				description:
					"Registration Inspector lookup: the event's registrations, newest first (paged), or only those of players whose name, GHIN, or email matches search.",
				roles: ["event-admin"],
				annotations: READ,
				inputSchema: z.object({ eventId: id, ...listInput }),
				run: ({ eventId, search, ...paging }) =>
					this.inspector.search(eventId, searchTerm(search), pagingOf(paging)),
			}),

			tool({
				name: "inspect_registration",
				title: "Inspect a registration",
				description:
					"Registration Inspector: one registration's slots, fees, payments, refunds, a live Stripe check flagging mismatches, and its change log.",
				roles: ["event-admin"],
				annotations: READ,
				inputSchema: z.object({ eventId: id, registrationId: id }),
				run: ({ eventId, registrationId }) => this.inspector.inspect(eventId, registrationId),
			}),

			tool({
				name: "roll_forward_season",
				title: "Roll a season forward",
				description:
					"Creates next season's events from a source season's: each event proposed 364 days later with the year in its name moved forward; settings, courses, fees, sessions, and slots copied. The dry run lists each event's issues. Applying creates all events, or none if any has an issue." +
					APPLY_NOTE,
				roles: ["event-admin"],
				annotations: WRITE,
				inputSchema: z.object({
					fromSeason: season,
					toSeason: season.optional().describe("Defaults to the season after fromSeason"),
					drop: z.array(id).default([]).describe("Source event ids to leave out"),
					changes: z
						.array(
							z.object({
								sourceEventId: id,
								name: z.string().optional(),
								startDate: z.string().optional().describe("YYYY-MM-DD"),
							}),
						)
						.default([])
						.describe("A different name or date than proposed, by source event id"),
					apply,
				}),
				run: async (args, ctx) => {
					const toSeason = args.toSeason ?? args.fromSeason + 1
					const proposed = await this.rollForward.preview({ fromSeason: args.fromSeason, toSeason })
					const known = new Set(proposed.events.map((e) => e.sourceEventId))
					for (const sourceId of [...args.drop, ...args.changes.map((c) => c.sourceEventId)]) {
						if (!known.has(sourceId)) {
							throw new ToolError(
								`Event ${sourceId} is not an event of the ${args.fromSeason} season`,
							)
						}
					}
					const changes = new Map(args.changes.map((c) => [c.sourceEventId, c]))
					const events: RollForwardEventInput[] = proposed.events
						.filter((e) => !args.drop.includes(e.sourceEventId))
						.map((e) => ({
							sourceEventId: e.sourceEventId,
							name: changes.get(e.sourceEventId)?.name ?? e.name,
							startDate: changes.get(e.sourceEventId)?.startDate ?? e.startDate,
						}))
					if (events.length === 0) throw new ToolError("No events left to roll forward")

					const body = { fromSeason: args.fromSeason, toSeason, events }
					if (!args.apply) {
						const preview = await this.rollForward.preview(body)
						const refused = preview.events.filter((e) => e.issues.length > 0).length
						return { dryRun: true, ...preview, dropped: args.drop, refused }
					}
					const result = await this.rollForward.apply(body, ctx.audit)
					void this.publicSite.revalidate([EVENTS_TAG])
					return result
				},
			}),

			tool({
				name: "change_season_fee",
				title: "Change a fee across a season",
				description:
					"Every amount of one fee type equal to fromAmount becomes toAmount across a season (event fees, overrides, and session fees), optionally for one event type. Events with registrations, or whose registration has opened, are listed and left unchanged." +
					APPLY_NOTE,
				roles: ["event-admin"],
				annotations: WRITE,
				inputSchema: z.object({
					season,
					feeType: z.string().describe('A fee type name (e.g. "Cart Fee") or id'),
					fromAmount: z.number().nonnegative(),
					toAmount: z.number().nonnegative(),
					eventType: z
						.string()
						.optional()
						.describe("An event type code (N, W, ...); every type when omitted"),
					apply,
				}),
				run: async (args, ctx) => {
					const body = {
						season: args.season,
						feeTypeId: await this.feeTypeId(args.feeType),
						fromAmount: args.fromAmount,
						toAmount: args.toAmount,
						eventType: (args.eventType?.toUpperCase() as EventTypeValue | undefined) ?? null,
					}
					if (!args.apply) return { dryRun: true, ...(await this.feeChange.preview(body)) }
					const result = await this.feeChange.apply(body, ctx.audit)
					void this.publicSite.revalidate([EVENTS_TAG])
					return result
				},
			}),

			// ── Document library (ADR 0007). The service enforces visibility and document-admin rights.

			tool({
				name: "list_library_folders",
				title: "Library folders",
				description:
					"Every folder of the board's document library the operator can see (id, name, parentId; parentId null is the top level), and whether they are a document admin.",
				roles: ["board"],
				annotations: READ,
				run: (_args, ctx) => this.library.folders(ctx.user),
			}),

			tool({
				name: "list_library_folder",
				title: "Library folder contents",
				description:
					"One library folder's subfolders and files (with tags and current version), and its path.",
				roles: ["board"],
				annotations: READ,
				inputSchema: z.object({ folderId: folderRef }),
				run: ({ folderId }, ctx) => this.library.contents(ctx.user, folderOf(folderId)),
			}),

			tool({
				name: "get_library_file",
				title: "Library file",
				description:
					"One library file: its folder path, tags, who created and last changed it, and every version, newest first.",
				roles: ["board"],
				annotations: READ,
				inputSchema: z.object({ fileId: id }),
				run: ({ fileId }, ctx) => this.library.file(ctx.user, fileId),
			}),

			tool({
				name: "get_library_file_text",
				title: "Library file text",
				description:
					"The text extracted from a library file's current version, to read or summarize it. Long text comes in pages: when truncated is true, call again with offset + the length of text. text is null when none could be extracted (scanned PDFs, images).",
				roles: ["board"],
				annotations: READ,
				inputSchema: z.object({
					fileId: id,
					offset: z.number().int().nonnegative().default(0).describe("Character to start from"),
				}),
				run: ({ fileId, offset }, ctx) => this.library.fileText(ctx.user, fileId, offset),
			}),

			tool({
				name: "search_library",
				title: "Search the library",
				description:
					"Finds library files by words in their name or text, by tag, or both (up to 50, best first, with a snippet of the matching text). File ids feed get_library_file_text and get_library_file.",
				roles: ["board"],
				annotations: READ,
				inputSchema: z.object({
					query: z.string().optional().describe("Words to find in file names and text"),
					tag: z.string().optional().describe("Only files with this tag"),
				}),
				run: ({ query, tag }, ctx) => {
					if (!query?.trim() && !tag?.trim()) throw new ToolError("Give a query, a tag, or both")
					return this.library.search(ctx.user, query, tag)
				},
			}),

			tool({
				name: "get_library_download_url",
				title: "Library download link",
				description:
					"A link to download a library file (the current version unless one is given). It works for 5 minutes; give it to the operator rather than storing it.",
				roles: ["board"],
				annotations: READ,
				inputSchema: z.object({
					fileId: id,
					version: id.optional().describe("A version number from get_library_file"),
				}),
				run: async ({ fileId, version }, ctx) => {
					const v = version ?? (await this.library.file(ctx.user, fileId)).version
					return this.library.versionUrl(ctx.user, fileId, v, "attachment")
				},
			}),

			tool({
				name: "list_library_tags",
				title: "Library tags",
				description: "The library's tags, with how many visible files carry each.",
				roles: ["board"],
				annotations: READ,
				run: (_args, ctx) => this.library.tags(ctx.user),
			}),

			tool({
				name: "set_library_file_tags",
				title: "Set a library file's tags",
				description:
					"Replaces a library file's tags with the given names. Tags that don't exist yet are created; an empty list removes them all." +
					APPLY_NOTE,
				roles: ["board"],
				annotations: WRITE,
				inputSchema: z.object({ fileId: id, tags: z.array(z.string()), apply }),
				run: async ({ fileId, tags, apply }, ctx) => {
					if (!apply) {
						const file = await this.library.file(ctx.user, fileId)
						return {
							dryRun: true,
							file: { id: file.id, name: file.name },
							before: file.tags.map((t) => t.name),
							after: tags,
						}
					}
					return this.library.setFileTags(actor(ctx), fileId, { names: tags })
				},
			}),

			tool({
				name: "update_library_file",
				title: "Rename or move a library file",
				description:
					"Renames a library file (keeping its extension), moves it to another folder, or both. Document admins only." +
					APPLY_NOTE,
				roles: ["board"],
				annotations: WRITE,
				inputSchema: z.object({
					fileId: id,
					name: z.string().optional().describe("The new name, with the same extension"),
					folderId: folderRef.optional().describe("The folder to move it to"),
					apply,
				}),
				run: async ({ fileId, name, folderId, apply }, ctx) => {
					this.requireDocumentAdmin(ctx)
					if (name === undefined && folderId === undefined) {
						throw new ToolError("Give a new name, a folder to move it to, or both")
					}
					const input = {
						...(name !== undefined ? { name } : {}),
						...(folderId !== undefined ? { folderId: folderOf(folderId) } : {}),
					}
					if (!apply) {
						const file = await this.library.file(ctx.user, fileId)
						const before = { name: file.name, folderId: file.folderId }
						return { dryRun: true, fileId, before, after: { ...before, ...input } }
					}
					return this.library.updateFile(actor(ctx), fileId, input)
				},
			}),

			tool({
				name: "move_library_files",
				title: "Move library files",
				description:
					"Moves several library files into one folder, all or none: if any file is missing or a name is already taken in the folder, nothing moves. Files already there are left out. The dry run runs every check and lists each file's change. Document admins only." +
					APPLY_NOTE,
				roles: ["board"],
				annotations: WRITE,
				inputSchema: z.object({
					fileIds: bulkFileIds,
					folderId: folderRef.describe("The folder to move them to"),
					apply,
				}),
				run: ({ fileIds, folderId, apply }, ctx) => {
					this.requireDocumentAdmin(ctx)
					return this.library.moveFiles(actor(ctx), {
						fileIds,
						folderId: folderOf(folderId),
						dryRun: !apply,
					})
				},
			}),

			tool({
				name: "delete_library_files",
				title: "Delete library files",
				description:
					"Moves several library files to Trash, all or none. Each becomes its own Trash entry that a document admin can restore in the admin site. Document admins only." +
					APPLY_NOTE,
				roles: ["board"],
				annotations: WRITE,
				inputSchema: z.object({ fileIds: bulkFileIds, apply }),
				run: ({ fileIds, apply }, ctx) => {
					this.requireDocumentAdmin(ctx)
					return this.library.deleteFiles(actor(ctx), { fileIds, dryRun: !apply })
				},
			}),

			tool({
				name: "tag_library_files",
				title: "Add or remove tags on library files",
				description:
					"Adds tags to and removes tags from several library files, keeping each file's other tags (unlike set_library_file_tags, which replaces them). Tags that don't exist yet are created; existing tags keep their spelling. Files whose tags already match are left out. All or none." +
					APPLY_NOTE,
				roles: ["board"],
				annotations: WRITE,
				inputSchema: z.object({
					fileIds: bulkFileIds,
					add: z.array(z.string()).default([]).describe("Tags to add"),
					remove: z.array(z.string()).default([]).describe("Tags to remove"),
					apply,
				}),
				run: ({ fileIds, add, remove, apply }, ctx) => {
					if (add.length === 0 && remove.length === 0) {
						throw new ToolError("Give tags to add, tags to remove, or both")
					}
					return this.library.updateFilesTags(actor(ctx), {
						fileIds,
						add,
						remove,
						dryRun: !apply,
					})
				},
			}),

			tool({
				name: "create_library_folder",
				title: "Create a library folder",
				description:
					"Creates a library folder at the top level or inside another (at most 4 levels deep). New folders are open to every Board member. Document admins only." +
					APPLY_NOTE,
				roles: ["board"],
				annotations: WRITE,
				inputSchema: z.object({
					name: z.string(),
					parentId: folderRef.default("root").describe("The folder to create it in"),
					apply,
				}),
				run: async ({ name, parentId, apply }, ctx) => {
					this.requireDocumentAdmin(ctx)
					const parent = folderOf(parentId)
					if (!apply) {
						const contents = await this.library.contents(ctx.user, parent)
						const taken = contents.folders.some((f) => sameLibraryName(f.name, name))
						return {
							dryRun: true,
							wouldCreate: { name, parentId: parent },
							path: contents.path,
							nameTaken: taken,
						}
					}
					return this.library.createFolder(actor(ctx), { name, parentId: parent })
				},
			}),

			tool({
				name: "update_library_folder",
				title: "Rename or move a library folder",
				description:
					"Renames a library folder, moves it (with everything in it) under another folder or to the top level, or both. Document admins only." +
					APPLY_NOTE,
				roles: ["board"],
				annotations: WRITE,
				inputSchema: z.object({
					folderId: id,
					name: z.string().optional(),
					parentId: folderRef.optional().describe("The folder to move it into"),
					apply,
				}),
				run: async ({ folderId, name, parentId, apply }, ctx) => {
					this.requireDocumentAdmin(ctx)
					if (name === undefined && parentId === undefined) {
						throw new ToolError("Give a new name, a folder to move it into, or both")
					}
					const input = {
						...(name !== undefined ? { name } : {}),
						...(parentId !== undefined ? { parentId: folderOf(parentId) } : {}),
					}
					if (!apply) {
						const { folder } = await this.library.contents(ctx.user, folderId)
						const before = { name: folder!.name, parentId: folder!.parentId }
						return { dryRun: true, folderId, before, after: { ...before, ...input } }
					}
					return this.library.updateFolder(actor(ctx), folderId, input)
				},
			}),
			...clubTools({ content: this.content, documents: this.documents, photos: this.photos }),
			...golfGeniusTools({
				preparation: this.preparation,
				jobs: this.golfGeniusJobs,
				rosterExport: this.rosterExport,
			}),
			...closeoutTools({
				closeout: this.closeout,
				resultsPdf: this.resultsPdf,
				jobs: this.golfGeniusJobs,
				reports: this.reports,
			}),
			...reportTools(this.reports),
			...payoutTools(this.payouts),
			...directPaymentTools(this.directPayments),
			...playerTools({ eventPlayers: this.eventPlayers, publicSite: this.publicSite }),
			...recordTools({
				records: this.records,
				players: this.players,
				feeTypes: this.feeTypes,
				policies: this.policies,
			}),
		]
	}

	private requireDocumentAdmin(ctx: ToolContext): void {
		if (!isDocumentAdmin(ctx.user)) {
			throw new ToolError("Only document admins (Board and Document Admin) can do this")
		}
	}

	/** The warning on the event, or a refusal naming the warnings it does have. */
	private async findWarning(eventId: number, code: string, subject: string) {
		const current: EventReadiness = await this.readiness.forEvent(eventId)
		const finding = current.findings.find(
			(f) => f.severity === "warning" && f.code === code && f.subject === subject,
		)
		if (!finding) {
			const warnings = current.findings
				.filter((f) => f.severity === "warning")
				.map((f) => `${f.code} ${f.subject}`.trim())
			throw new ToolError(
				`Event ${eventId} has no warning ${code} ${subject}`.trim() +
					(warnings.length ? `. Its warnings: ${warnings.join("; ")}` : ""),
			)
		}
		return finding
	}

	private async feeTypeId(value: string): Promise<number> {
		if (/^\d+$/.test(value)) return Number(value)
		const types = await this.eventSetup.listFeeTypes()
		const match = types.find((t) => t.name.toLowerCase() === value.trim().toLowerCase())
		if (!match) {
			throw new ToolError(
				`No fee type named "${value}". Fee types: ${types.map((t) => t.name).join(", ")}`,
			)
		}
		return match.id
	}
}
