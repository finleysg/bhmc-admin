import { z } from "zod"

import { HttpException, Inject, Injectable, Logger } from "@nestjs/common"
import type { McpServer } from "@modelcontextprotocol/server"
import { hasAdminRole } from "@repo/domain/functions"
import type {
	AdminRole,
	DjangoUser,
	EventReadiness,
	EventTypeValue,
	RollForwardEventInput,
} from "@repo/domain/types"

import type { AuditContext } from "../audit"
import { toCurrentUser } from "../auth"
import { EventSetupService } from "../events/setup/event-setup.service"
import { SeasonFeeChangeService } from "../events/setup/season-fee-change.service"
import { SeasonRollForwardService } from "../events/setup/season-roll-forward.service"
import { EVENTS_TAG, PublicSiteService } from "../public-site"
import { ReadinessService, summarize } from "../readiness"
import { InspectorService } from "../registration/inspector/inspector.service"

/** The user a tool runs for, and the audit context its changes are recorded under. */
export interface ToolContext {
	user: DjangoUser
	audit: AuditContext
}

interface ToolAnnotations {
	readOnlyHint?: boolean
	destructiveHint?: boolean
	idempotentHint?: boolean
}

/** One MCP tool. `roles`: any one of them is required; empty means any admin. */
export interface McpTool {
	name: string
	title: string
	description: string
	roles: AdminRole[]
	annotations: ToolAnnotations
	inputSchema?: z.ZodObject
	run: (args: never, ctx: ToolContext) => Promise<unknown>
}

function tool<S extends z.ZodObject | undefined>(
	definition: Omit<McpTool, "inputSchema" | "run"> & {
		inputSchema?: S
		run: (
			args: S extends z.ZodObject ? z.infer<S> : undefined,
			ctx: ToolContext,
		) => Promise<unknown>
	},
): McpTool {
	return definition
}

/** Thrown by a tool for a request it refuses; shown to the agent as the tool's error. */
export class ToolError extends Error {}

const READ: ToolAnnotations = { readOnlyHint: true }
const WRITE: ToolAnnotations = { readOnlyHint: false, destructiveHint: true, idempotentHint: false }
const APPLY_NOTE =
	" Without apply (the default) this is a dry run: it returns exactly what would change and changes nothing. Call again with apply: true to make the change, after the operator has confirmed the preview."

const id = z.number().int().positive()
const season = z.number().int().min(2000).max(2100)
const apply = z.boolean().default(false).describe("Make the change. Omit for a dry run.")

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
	) {
		this.all = this.define()
	}

	/** The tools the user's roles allow. */
	forUser(user: DjangoUser): McpTool[] {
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
					"Registration Inspector lookup: the event's registrations, or only those of players matching a name, GHIN, or email.",
				roles: ["event-admin"],
				annotations: READ,
				inputSchema: z.object({
					eventId: id,
					player: z.string().optional().describe("Name, GHIN, or email"),
				}),
				run: ({ eventId, player }) => this.inspector.search(eventId, player ?? ""),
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
		]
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
