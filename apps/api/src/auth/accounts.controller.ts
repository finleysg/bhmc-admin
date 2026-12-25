import type { CookieOptions, Request, Response } from "express"

import {
	Body,
	Controller,
	Get,
	HttpCode,
	Inject,
	Ip,
	Post,
	Req,
	Res,
	UseGuards,
} from "@nestjs/common"
import type { DjangoUserResponse } from "@repo/domain/types"

import type { AuthenticatedRequest } from "."
import { AccountThrottlerGuard } from "./account-throttler.guard"
import { AccountsService } from "./accounts.service"
import { Public } from "./decorators/public.decorator"
import { requestToken } from "./request-token"

const COOKIE = "access_token"
const COOKIE_MAX_AGE_MS = 90 * 24 * 3600_000

/** In production the cookie is shared by the public and admin sites. */
function cookieOptions(): CookieOptions {
	const production = process.env.NODE_ENV === "production"
	return {
		path: "/",
		httpOnly: true,
		sameSite: "lax",
		secure: production,
		domain: production ? ".bhmc.org" : undefined,
	}
}

function setTokenCookie(res: Response, token: string): void {
	res.cookie(COOKIE, token, { ...cookieOptions(), maxAge: COOKIE_MAX_AGE_MS })
}

/** Sign-in and accounts, at the paths and with the bodies Django (Djoser) used. */
@Controller("auth")
export class AccountsController {
	constructor(@Inject(AccountsService) private readonly accounts: AccountsService) {}

	/** The token is only ever sent as an httponly cookie. */
	@Post("token/login")
	@Public()
	@HttpCode(200)
	async login(
		@Body() body: unknown,
		@Ip() ip: string | undefined,
		@Res({ passthrough: true }) res: Response,
	): Promise<void> {
		setTokenCookie(res, await this.accounts.login(body, ip))
	}

	/** Public, so a browser holding a dead token still gets its cookie cleared. */
	@Post("token/logout")
	@Public()
	@HttpCode(204)
	async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
		const token = requestToken(req)
		if (token) await this.accounts.logout(token)
		res.clearCookie(COOKIE, cookieOptions())
	}

	@Get("users/me")
	me(@Req() { user }: AuthenticatedRequest): DjangoUserResponse {
		return {
			id: user.id,
			email: user.email,
			first_name: user.firstName,
			last_name: user.lastName,
			is_active: user.isActive,
			is_staff: user.isStaff,
			is_superuser: user.isSuperuser,
			ghin: user.ghin,
			birth_date: user.birthDate,
			player_id: user.playerId,
			groups: user.groups.map((name) => ({ name })),
		}
	}

	@Post("users")
	@Public()
	@UseGuards(AccountThrottlerGuard)
	register(@Body() body: unknown): Promise<void> {
		return this.accounts.register(body)
	}

	@Post("users/activation")
	@Public()
	@HttpCode(204)
	activate(@Body() body: unknown): Promise<void> {
		return this.accounts.activate(body)
	}

	@Post("users/reset_password")
	@Public()
	@UseGuards(AccountThrottlerGuard)
	@HttpCode(204)
	requestPasswordReset(@Body() body: unknown): Promise<void> {
		return this.accounts.requestPasswordReset(body)
	}

	@Post("users/reset_password_confirm")
	@Public()
	@HttpCode(204)
	resetPassword(@Body() body: unknown, @Ip() ip: string | undefined): Promise<void> {
		return this.accounts.resetPassword(body, ip)
	}

	@Post("users/set_password")
	@HttpCode(204)
	async changePassword(
		@Req() req: AuthenticatedRequest,
		@Body() body: unknown,
		@Res({ passthrough: true }) res: Response,
	): Promise<void> {
		setTokenCookie(res, await this.accounts.changePassword(req.user, body))
	}
}
