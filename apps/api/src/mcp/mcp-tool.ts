import { z } from "zod"

import { PAGE_SIZES, type AdminRole, type DjangoUser } from "@repo/domain/types"

import type { AuditContext } from "../audit"
import { parsePaging, type Paging } from "../common"

/** The user a tool runs for, and the audit context its changes are recorded under. */
export interface ToolContext {
	user: DjangoUser
	audit: AuditContext
}

export interface ToolAnnotations {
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

export function tool<S extends z.ZodObject | undefined>(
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

export const READ: ToolAnnotations = { readOnlyHint: true }
export const WRITE: ToolAnnotations = {
	readOnlyHint: false,
	destructiveHint: true,
	idempotentHint: false,
}
export const APPLY_NOTE =
	" Without apply (the default) this is a dry run: it returns exactly what would change and changes nothing. Call again with apply: true to make the change, after the operator has confirmed the preview."

export const id = z.number().int().positive()
export const apply = z.boolean().default(false).describe("Make the change. Omit for a dry run.")

/** The paging every list tool takes (ADR 0008); lists return { items, total, page, pageSize }. */
export const listInput = {
	search: z.string().optional().describe("Words to match"),
	page: z.number().int().min(1).default(1).describe("The page, from 1"),
	pageSize: z
		.union(
			PAGE_SIZES.map((n) => z.literal(n)) as [
				z.ZodLiteral<25>,
				z.ZodLiteral<50>,
				z.ZodLiteral<100>,
			],
		)
		.default(25)
		.describe(`Items per page: ${PAGE_SIZES.join(", ")}`),
}

export function pagingOf(args: { page: number; pageSize: number }): Paging {
	return parsePaging({ page: String(args.page), pageSize: String(args.pageSize) })
}
