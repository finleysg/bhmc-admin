import type { Response } from "express"

import {
	type CanActivate,
	type ExecutionContext,
	Inject,
	Injectable,
	UnauthorizedException,
} from "@nestjs/common"

import type { AuthenticatedRequest } from "../auth"
import { oauthConfig, OAuthService } from "../oauth"

/**
 * Admits MCP requests carrying a live access token from the API's OAuth server whose user
 * still holds an admin role. Otherwise answers 401 with the RFC 9728 challenge that tells
 * the client where to sign in. (The endpoint is @Public(), so JwtAuthGuard skips it.)
 */
@Injectable()
export class McpAuthGuard implements CanActivate {
	constructor(@Inject(OAuthService) private readonly oauth: OAuthService) {}

	async canActivate(context: ExecutionContext): Promise<boolean> {
		const req = context.switchToHttp().getRequest<AuthenticatedRequest>()
		const header = req.headers.authorization
		const token = header?.match(/^Bearer\s+(\S+)$/i)?.[1]
		const user = token ? await this.oauth.verifyAccessToken(token) : null
		if (!user) {
			const { issuer } = oauthConfig()
			const metadata = `${issuer}/.well-known/oauth-protected-resource/mcp`
			const error = token ? `, error="invalid_token"` : ""
			context
				.switchToHttp()
				.getResponse<Response>()
				.setHeader("WWW-Authenticate", `Bearer resource_metadata="${metadata}"${error}`)
			throw new UnauthorizedException(token ? "Invalid or expired token" : "Missing bearer token")
		}
		req.user = user
		return true
	}
}
