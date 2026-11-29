import { z } from "zod"

import type { AdminRole, DjangoUser } from "@repo/domain/types"

import type { AuditContext } from "../audit"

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
