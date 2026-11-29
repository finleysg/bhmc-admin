import { randomUUID } from "crypto"
import { z } from "zod"

import { HttpException, Inject, Injectable } from "@nestjs/common"
import { hasAdminRole } from "@repo/domain/functions"
import type { DjangoUser } from "@repo/domain/types"

import { pkceChallenge, randomToken, safeEqual, sha256, sign, verifySigned } from "./crypto"
import { verifyDjangoPassword } from "./django-password"
import { oauthConfig } from "./oauth.config"
import { type NewToken, OAuthRepository, type OAuthTokenRow } from "./oauth.repository"
import { isAllowedRedirectUri } from "./redirect-uris"

const CODE_TTL_MS = 60_000
const ACCESS_TTL_S = 3600
const REFRESH_TTL_MS = 30 * 24 * 3600_000
/** How long a sign-in page may sit open before it must be reloaded from the client. */
const SIGN_IN_TTL_MS = 15 * 60_000
const MAX_FAILED_SIGN_INS = 5
const FAILED_SIGN_IN_WINDOW_MS = 15 * 60_000

/** An OAuth error response: `{ error, error_description }` (RFC 6749 §5.2, RFC 7591 §3.2.2). */
export class OAuthError extends HttpException {
	constructor(
		readonly error: string,
		readonly description: string,
		status = 400,
	) {
		super({ error, error_description: description }, status)
	}
}

/** An authorize request that can't be redirected back to the client: shown to the user. */
export class AuthorizePageError extends Error {}

/** A sign-in that failed; the page is shown again with the message. */
export class SignInError extends Error {}

/** A validated authorize request, carried (signed) through the sign-in form. */
export interface AuthorizationRequest {
	clientId: string
	clientName: string
	redirectUri: string
	codeChallenge: string
	state?: string
	resource: string
	/** Issued at (ms). */
	iat: number
}

export interface TokenResponse {
	access_token: string
	token_type: "Bearer"
	expires_in: number
	refresh_token: string
}

const registrationSchema = z.object({
	redirect_uris: z.array(z.string().max(500)).min(1).max(10),
	client_name: z.string().max(200).optional(),
})

const authorizeSchema = z.object({
	response_type: z.string().optional(),
	client_id: z.string().max(64).optional(),
	redirect_uri: z.string().max(500).optional(),
	code_challenge: z.string().optional(),
	code_challenge_method: z.string().optional(),
	state: z.string().max(1000).optional(),
	resource: z.string().optional(),
})

const tokenSchema = z.discriminatedUnion("grant_type", [
	z.object({
		grant_type: z.literal("authorization_code"),
		code: z.string(),
		code_verifier: z.string(),
		client_id: z.string(),
		redirect_uri: z.string(),
		resource: z.string().optional(),
	}),
	z.object({
		grant_type: z.literal("refresh_token"),
		refresh_token: z.string(),
		client_id: z.string(),
		resource: z.string().optional(),
	}),
])

/** May this user connect an agent? Any admin role, or Board for the library tools (a superuser holds every role). */
export function canUseAgents(user: DjangoUser | null): user is DjangoUser {
	return !!user && user.isActive && hasAdminRole(user, ["event-admin", "club-admin", "board"])
}

/**
 * The API's OAuth 2.1 authorization server for agent clients (MCP): dynamic client
 * registration, authorization code with PKCE (S256) after signing in with the operator's
 * club password, and rotating refresh tokens. Django is not involved (ADR 0006).
 */
@Injectable()
export class OAuthService {
	private readonly attempts = new Map<string, { count: number; resetAt: number }>()

	constructor(@Inject(OAuthRepository) private readonly repository: OAuthRepository) {}

	/** RFC 8414 authorization server metadata. */
	authorizationServerMetadata() {
		const { issuer } = oauthConfig()
		return {
			issuer,
			authorization_endpoint: `${issuer}/oauth/authorize`,
			token_endpoint: `${issuer}/oauth/token`,
			registration_endpoint: `${issuer}/oauth/register`,
			revocation_endpoint: `${issuer}/oauth/revoke`,
			response_types_supported: ["code"],
			grant_types_supported: ["authorization_code", "refresh_token"],
			code_challenge_methods_supported: ["S256"],
			token_endpoint_auth_methods_supported: ["none"],
			revocation_endpoint_auth_methods_supported: ["none"],
			authorization_response_iss_parameter_supported: true,
		}
	}

	/** RFC 9728 protected resource metadata for the MCP endpoint. */
	protectedResourceMetadata() {
		const { issuer, resource } = oauthConfig()
		return {
			resource,
			authorization_servers: [issuer],
			bearer_methods_supported: ["header"],
			resource_name: "BHMC Admin",
		}
	}

	/** RFC 7591 dynamic client registration. Every client is public (PKCE, no secret). */
	async register(body: unknown) {
		const parsed = registrationSchema.safeParse(body)
		if (!parsed.success) {
			throw new OAuthError("invalid_client_metadata", "redirect_uris is required")
		}
		const { redirect_uris, client_name = "" } = parsed.data
		const refused = redirect_uris.find((uri) => !isAllowedRedirectUri(uri))
		if (refused) {
			throw new OAuthError("invalid_redirect_uri", `Redirect URI not allowed: ${refused}`)
		}
		const clientId = randomToken(24)
		await this.repository.createClient(clientId, client_name, redirect_uris)
		return {
			client_id: clientId,
			client_id_issued_at: Math.floor(Date.now() / 1000),
			client_name,
			redirect_uris,
			grant_types: ["authorization_code", "refresh_token"],
			response_types: ["code"],
			token_endpoint_auth_method: "none",
		}
	}

	/**
	 * Validates an authorize request. Problems with the client or redirect URI are shown
	 * to the user (AuthorizePageError); others are returned to the client as a redirect URL.
	 */
	async authorize(
		query: unknown,
	): Promise<{ request: AuthorizationRequest; signed: string } | { redirect: string }> {
		const q = authorizeSchema.safeParse(query)
		if (!q.success || !q.data.client_id || !q.data.redirect_uri) {
			throw new AuthorizePageError("This sign-in link is missing its client or redirect address.")
		}
		const client = await this.repository.findClient(q.data.client_id)
		if (!client)
			throw new AuthorizePageError("This app isn't registered. Reconnect it and try again.")
		if (!client.redirectUris.includes(q.data.redirect_uri)) {
			throw new AuthorizePageError(
				"This sign-in link has a redirect address the app didn't register.",
			)
		}

		const { issuer, resource, secret } = oauthConfig()
		const fail = (error: string, description: string) => ({
			redirect: withParams(q.data.redirect_uri!, {
				error,
				error_description: description,
				state: q.data.state,
				iss: issuer,
			}),
		})
		if (q.data.response_type !== "code") {
			return fail("unsupported_response_type", "response_type must be code")
		}
		if (!q.data.code_challenge || q.data.code_challenge_method !== "S256") {
			return fail("invalid_request", "PKCE with code_challenge_method S256 is required")
		}
		if (q.data.resource && q.data.resource !== resource) {
			return fail("invalid_target", `The only resource is ${resource}`)
		}
		const request: AuthorizationRequest = {
			clientId: client.clientId,
			clientName: client.clientName,
			redirectUri: q.data.redirect_uri,
			codeChallenge: q.data.code_challenge,
			state: q.data.state,
			resource,
			iat: Date.now(),
		}
		return { request, signed: sign(request, secret) }
	}

	/** Reads back the signed authorize request from the sign-in form. */
	readSignedRequest(signed: unknown): AuthorizationRequest {
		const request =
			typeof signed === "string"
				? verifySigned<AuthorizationRequest>(signed, oauthConfig().secret)
				: null
		if (!request)
			throw new AuthorizePageError("This sign-in form is invalid. Start again from the app.")
		if (Date.now() - request.iat > SIGN_IN_TTL_MS) {
			throw new AuthorizePageError("This sign-in form has expired. Start again from the app.")
		}
		return request
	}

	/**
	 * Signs the operator in with their club email and password and returns the redirect
	 * carrying a single-use authorization code. Only admins (any role) may connect agents.
	 */
	async signIn(request: AuthorizationRequest, email: unknown, password: unknown): Promise<string> {
		if (typeof email !== "string" || typeof password !== "string" || !email || !password) {
			throw new SignInError("Enter your email and password.")
		}
		// Counted before the first await, so parallel attempts can't all pass the check.
		const key = email.trim().toLowerCase()
		this.reserveAttempt(key)

		const logins = await this.repository.findLoginsByEmail(email.trim())
		const login = logins.length === 1 ? logins[0] : undefined
		if (!login || !(await verifyDjangoPassword(password, login.password))) {
			throw new SignInError("That email and password don't match.")
		}
		this.attempts.delete(key)

		const user = await this.repository.findUser(login.id)
		if (!canUseAgents(user)) {
			throw new SignInError(
				"Only Event Admins, Club Admins, and Board members can connect an assistant.",
			)
		}

		const client = await this.repository.findClient(request.clientId)
		if (!client)
			throw new AuthorizePageError("This app isn't registered. Reconnect it and try again.")
		const code = randomToken()
		await this.repository.createCode({
			codeHash: sha256(code),
			clientPk: client.id,
			userId: user.id,
			codeChallenge: request.codeChallenge,
			redirectUri: request.redirectUri,
			resource: request.resource,
			expiresAt: new Date(Date.now() + CODE_TTL_MS),
		})
		return withParams(request.redirectUri, {
			code,
			state: request.state,
			iss: oauthConfig().issuer,
		})
	}

	/** The token endpoint: authorization_code and refresh_token grants. */
	async token(body: unknown): Promise<TokenResponse> {
		const parsed = tokenSchema.safeParse(body)
		if (!parsed.success) {
			throw new OAuthError("invalid_request", "Missing or unsupported token request parameters")
		}
		const data = parsed.data
		const { resource } = oauthConfig()
		if (data.resource && data.resource !== resource) {
			throw new OAuthError("invalid_target", `The only resource is ${resource}`)
		}
		const client = await this.repository.findClient(data.client_id)
		if (!client) throw new OAuthError("invalid_client", "Unknown client", 401)

		if (data.grant_type === "authorization_code") {
			const code = await this.repository.consumeCode(sha256(data.code))
			if (
				!code ||
				code.clientPk !== client.id ||
				code.redirectUri !== data.redirect_uri ||
				!safeEqual(pkceChallenge(data.code_verifier), code.codeChallenge)
			) {
				throw new OAuthError("invalid_grant", "The authorization code is invalid or expired")
			}
			await this.requireAgentUser(code.userId)
			return this.issue(client.id, code.userId, randomUUID(), code.resource)
		}

		const current = await this.repository.findByRefreshHash(sha256(data.refresh_token))
		if (!current || current.clientPk !== client.id) {
			throw new OAuthError("invalid_grant", "The refresh token is invalid")
		}
		// A revoked token goes on to rotate(), which treats it as a replay.
		if (!current.revokedAt && isPast(current.refreshExpiresAt)) {
			throw new OAuthError("invalid_grant", "The refresh token has expired")
		}
		await this.requireAgentUser(current.userId)
		const next = this.newToken(client.id, current.userId, current.familyId, current.resource)
		if ((await this.repository.rotate(current.id, current.familyId, next.row)) === "reused") {
			// A rotated-out refresh token was presented again: assume it was stolen.
			throw new OAuthError("invalid_grant", "The refresh token has been revoked")
		}
		return next.response
	}

	/** RFC 7009: revokes the token's whole grant. Unknown tokens are not an error. */
	async revoke(body: unknown): Promise<void> {
		const token = (body as { token?: unknown } | undefined)?.token
		if (typeof token !== "string" || !token) {
			throw new OAuthError("invalid_request", "token is required")
		}
		const hash = sha256(token)
		const row: OAuthTokenRow | null =
			(await this.repository.findByAccessHash(hash)) ??
			(await this.repository.findByRefreshHash(hash))
		if (row) await this.repository.revokeFamily(row.familyId)
	}

	/** The user behind a live access token, if they may still use agents. */
	async verifyAccessToken(token: string): Promise<DjangoUser | null> {
		const row = await this.repository.useAccessToken(sha256(token))
		if (!row) return null
		const user = await this.repository.findUser(row.userId)
		return canUseAgents(user) ? user : null
	}

	private async issue(
		clientPk: number,
		userId: number,
		familyId: string,
		resource: string,
	): Promise<TokenResponse> {
		const next = this.newToken(clientPk, userId, familyId, resource)
		await this.repository.createToken(next.row)
		return next.response
	}

	/** A new token pair: the row to store (hashes) and the response to send (secrets). */
	private newToken(clientPk: number, userId: number, familyId: string, resource: string) {
		const accessToken = randomToken()
		const refreshToken = randomToken()
		const row: NewToken = {
			accessTokenHash: sha256(accessToken),
			refreshTokenHash: sha256(refreshToken),
			clientPk,
			userId,
			familyId,
			resource,
			accessExpiresAt: new Date(Date.now() + ACCESS_TTL_S * 1000),
			refreshExpiresAt: new Date(Date.now() + REFRESH_TTL_MS),
		}
		const response: TokenResponse = {
			access_token: accessToken,
			token_type: "Bearer",
			expires_in: ACCESS_TTL_S,
			refresh_token: refreshToken,
		}
		return { row, response }
	}

	private async requireAgentUser(userId: number): Promise<void> {
		if (!canUseAgents(await this.repository.findUser(userId))) {
			throw new OAuthError("invalid_grant", "This user can no longer connect an assistant")
		}
	}

	/**
	 * Counts a sign-in attempt for the email, refusing it once MAX_FAILED_SIGN_INS attempts
	 * are recorded in the window. A correct password clears the count, so only failed (and
	 * still in-flight) attempts accumulate. Synchronous, so concurrent attempts are counted.
	 */
	private reserveAttempt(key: string): void {
		const now = Date.now()
		const entry = this.attempts.get(key)
		if (!entry || entry.resetAt <= now) {
			this.attempts.set(key, { count: 1, resetAt: now + FAILED_SIGN_IN_WINDOW_MS })
			return
		}
		if (entry.count >= MAX_FAILED_SIGN_INS) {
			throw new SignInError("Too many failed sign-ins. Try again in 15 minutes.")
		}
		entry.count++
	}
}

function withParams(uri: string, params: Record<string, string | undefined>): string {
	const url = new URL(uri)
	for (const [key, value] of Object.entries(params)) {
		if (value !== undefined) url.searchParams.set(key, value)
	}
	return url.toString()
}

/** Database datetimes are UTC strings ("YYYY-MM-DD HH:MM:SS[.ffffff]"). */
function isPast(dbDatetime: string): boolean {
	return new Date(`${dbDatetime.slice(0, 19).replace(" ", "T")}Z`).getTime() <= Date.now()
}
