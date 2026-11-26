import type { Response } from "express"

import {
	Controller,
	Delete,
	Get,
	HttpCode,
	Inject,
	Post,
	Req,
	Res,
	UseGuards,
} from "@nestjs/common"
import { NodeStreamableHTTPServerTransport } from "@modelcontextprotocol/node"
import { McpServer } from "@modelcontextprotocol/server"

import { type AuthenticatedRequest, Public } from "../auth"

import { McpAuthGuard } from "./mcp-auth.guard"
import { McpTools } from "./mcp-tools"

/**
 * The MCP endpoint (Streamable HTTP, stateless): each request gets a server with only the
 * tools the signed-in operator's roles allow.
 */
@Controller("mcp")
@Public()
@UseGuards(McpAuthGuard)
export class McpController {
	constructor(@Inject(McpTools) private readonly tools: McpTools) {}

	@Post()
	async handle(@Req() req: AuthenticatedRequest, @Res() res: Response): Promise<void> {
		const server = new McpServer({ name: "bhmc-admin", version: "1.0.0" })
		this.tools.register(server, { user: req.user, audit: { actorId: req.user.id, client: "mcp" } })
		const transport = new NodeStreamableHTTPServerTransport({ sessionIdGenerator: undefined })
		res.on("close", () => {
			void transport.close()
			void server.close()
		})
		await server.connect(transport)
		await transport.handleRequest(req, res, req.body)
	}

	/** Stateless: no server-initiated stream and no sessions to end. */
	@Get()
	@HttpCode(405)
	noStream(@Res({ passthrough: true }) res: Response) {
		res.setHeader("Allow", "POST")
		return { error: "Method not allowed" }
	}

	@Delete()
	@HttpCode(405)
	noSession(@Res({ passthrough: true }) res: Response) {
		res.setHeader("Allow", "POST")
		return { error: "Method not allowed" }
	}
}
