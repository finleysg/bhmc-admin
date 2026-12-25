import type { Response } from "express"

import {
	Body,
	Controller,
	Get,
	Header,
	HttpCode,
	Inject,
	Ip,
	Post,
	Query,
	Res,
} from "@nestjs/common"

import { Public } from "../auth"

import {
	AuthorizePageError,
	OAuthService,
	SignInError,
	type AuthorizationRequest,
} from "./oauth.service"
import { errorPage, signInPage } from "./sign-in-page"

/** Sign-in pages must not be framed by other sites (clickjacking). */
function sendPage(res: Response, status: number, html: string): void {
	res
		.status(status)
		.set({
			"Content-Type": "text/html; charset=utf-8",
			"Cache-Control": "no-store",
			"X-Frame-Options": "DENY",
			"Content-Security-Policy": "frame-ancestors 'none'",
		})
		.send(html)
}

/** Discovery documents for the authorization server and the MCP resource. */
@Controller(".well-known")
@Public()
export class OAuthMetadataController {
	constructor(@Inject(OAuthService) private readonly service: OAuthService) {}

	@Get("oauth-authorization-server")
	authorizationServer() {
		return this.service.authorizationServerMetadata()
	}

	@Get(["oauth-protected-resource", "oauth-protected-resource/mcp"])
	protectedResource() {
		return this.service.protectedResourceMetadata()
	}
}

/** The OAuth authorization server for agent clients (ADR 0006). */
@Controller("oauth")
@Public()
export class OAuthController {
	constructor(@Inject(OAuthService) private readonly service: OAuthService) {}

	@Post("register")
	@HttpCode(201)
	@Header("Cache-Control", "no-store")
	register(@Body() body: unknown) {
		return this.service.register(body)
	}

	@Get("authorize")
	async authorize(@Query() query: unknown, @Res() res: Response): Promise<void> {
		try {
			const result = await this.service.authorize(query)
			if ("redirect" in result) return res.redirect(302, result.redirect)
			sendPage(
				res,
				200,
				signInPage({ clientName: result.request.clientName, signedRequest: result.signed }),
			)
		} catch (error) {
			if (error instanceof AuthorizePageError) return sendPage(res, 400, errorPage(error.message))
			throw error
		}
	}

	@Post("authorize")
	async signIn(
		@Body() body: { request?: unknown; email?: unknown; password?: unknown },
		@Ip() ip: string | undefined,
		@Res() res: Response,
	): Promise<void> {
		let request: AuthorizationRequest
		try {
			request = this.service.readSignedRequest(body.request)
			res.redirect(302, await this.service.signIn(request, body.email, body.password, ip))
		} catch (error) {
			if (error instanceof AuthorizePageError) return sendPage(res, 400, errorPage(error.message))
			if (error instanceof SignInError) {
				return sendPage(
					res,
					401,
					signInPage({
						clientName: request!.clientName,
						signedRequest: body.request as string,
						email: typeof body.email === "string" ? body.email : undefined,
						error: error.message,
					}),
				)
			}
			throw error
		}
	}

	@Post("token")
	@HttpCode(200)
	@Header("Cache-Control", "no-store")
	token(@Body() body: unknown) {
		return this.service.token(body)
	}

	@Post("revoke")
	@HttpCode(200)
	async revoke(@Body() body: unknown): Promise<void> {
		await this.service.revoke(body)
	}
}
