import { pbkdf2Sync } from "crypto"

import type { DjangoUser } from "@repo/domain/types"

import type { AuthUserRepository } from "../../auth/auth-user.repository"
import { SignInAttempts } from "../../auth/sign-in-attempts"
import { pkceChallenge } from "../crypto"
import type {
	NewToken,
	OAuthClientRow,
	OAuthCodeRow,
	OAuthRepository,
	OAuthTokenRow,
} from "../oauth.repository"
import { OAuthError, OAuthService, SignInError } from "../oauth.service"

process.env.PUBLIC_API_URL = "https://api.test"
process.env.OAUTH_SECRET = "test-secret"

const REDIRECT = "https://claude.ai/api/mcp/auth_callback"
const VERIFIER = "a-code-verifier-that-is-long-enough-for-pkce-0123456789"

function djangoHash(password: string): string {
	const salt = "testsalt"
	return `pbkdf2_sha256$1000$${salt}$${pbkdf2Sync(password, salt, 1000, 32, "sha256").toString("base64")}`
}

const dbNow = (offsetMs = 0) =>
	new Date(Date.now() + offsetMs).toISOString().slice(0, 19).replace("T", " ")

/** An in-memory OAuthRepository and AuthUserRepository with one admin user (id 1). */
function fakeRepository() {
	const clients: OAuthClientRow[] = []
	const codes: OAuthCodeRow[] = []
	const tokens: OAuthTokenRow[] = []
	const users = new Map<number, { password: string; user: DjangoUser }>()
	const addUser = (id: number, groups: string[], password = "pw") =>
		users.set(id, {
			password: djangoHash(password),
			user: {
				id,
				email: `u${id}@example.com`,
				firstName: "U",
				lastName: String(id),
				isActive: true,
				isStaff: false,
				isSuperuser: false,
				ghin: null,
				birthDate: null,
				playerId: id,
				groups,
			},
		})
	addUser(1, ["Event Admin"])

	const repo = {
		createClient: (clientId: string, clientName: string, redirectUris: string[]) => {
			clients.push({
				id: clients.length + 1,
				clientId,
				clientName,
				redirectUris,
				createdAt: dbNow(),
			})
			return Promise.resolve()
		},
		findClient: (clientId: string) =>
			Promise.resolve(clients.find((c) => c.clientId === clientId) ?? null),
		createCode: (v: Omit<OAuthCodeRow, "id" | "usedAt" | "expiresAt"> & { expiresAt: Date }) => {
			codes.push({
				...v,
				id: codes.length + 1,
				usedAt: null,
				expiresAt: dbNow(v.expiresAt.getTime() - Date.now()),
			})
			return Promise.resolve()
		},
		consumeCode: (codeHash: string) => {
			const code = codes.find((c) => c.codeHash === codeHash && !c.usedAt && c.expiresAt > dbNow())
			if (!code) return Promise.resolve(null)
			code.usedAt = dbNow()
			return Promise.resolve(code)
		},
		createToken: (t: NewToken) => {
			tokens.push({
				...t,
				id: tokens.length + 1,
				accessExpiresAt: dbNow(t.accessExpiresAt.getTime() - Date.now()),
				refreshExpiresAt: dbNow(t.refreshExpiresAt.getTime() - Date.now()),
				createdAt: dbNow(),
				lastUsedAt: null,
				revokedAt: null,
			})
			return Promise.resolve()
		},
		useAccessToken: (hash: string) =>
			Promise.resolve(
				tokens.find(
					(t) => t.accessTokenHash === hash && !t.revokedAt && t.accessExpiresAt > dbNow(),
				) ?? null,
			),
		findByRefreshHash: (hash: string) =>
			Promise.resolve(tokens.find((t) => t.refreshTokenHash === hash) ?? null),
		findByAccessHash: (hash: string) =>
			Promise.resolve(tokens.find((t) => t.accessTokenHash === hash) ?? null),
		rotate: async (id: number, familyId: string, next: NewToken) => {
			const current = tokens.find((x) => x.id === id)!
			if (current.revokedAt) {
				await repo.revokeFamily(familyId)
				return "reused"
			}
			current.revokedAt = dbNow()
			await repo.createToken(next)
			return "rotated"
		},
		revokeFamily: (familyId: string) => {
			for (const t of tokens) if (t.familyId === familyId && !t.revokedAt) t.revokedAt = dbNow()
			return Promise.resolve()
		},
		findLoginsByEmail: (email: string) =>
			Promise.resolve(
				[...users.values()]
					.filter((u) => u.user.email === email)
					.map((u) => ({ id: u.user.id, password: u.password })),
			),
		findUser: (id: number) => Promise.resolve(users.get(id)?.user ?? null),
	}
	return {
		repo: repo as unknown as OAuthRepository,
		userRepo: repo as unknown as AuthUserRepository,
		tokens,
		users,
		addUser,
	}
}

async function connect(service: OAuthService, email = "u1@example.com") {
	const { client_id } = await service.register({ redirect_uris: [REDIRECT], client_name: "Claude" })
	const result = await service.authorize({
		response_type: "code",
		client_id,
		redirect_uri: REDIRECT,
		code_challenge: pkceChallenge(VERIFIER),
		code_challenge_method: "S256",
		state: "xyz",
	})
	if ("redirect" in result) throw new Error(result.redirect)
	const request = service.readSignedRequest(result.signed)
	const redirect = new URL(await service.signIn(request, email, "pw", "192.0.2.1"))
	return { client_id, code: redirect.searchParams.get("code")!, redirect }
}

describe("OAuthService", () => {
	let fake: ReturnType<typeof fakeRepository>
	let service: OAuthService

	beforeEach(() => {
		fake = fakeRepository()
		service = new OAuthService(fake.repo, fake.userRepo, new SignInAttempts())
	})

	it("refuses to register a client whose redirect URI isn't allowed", async () => {
		await expect(
			service.register({ redirect_uris: ["https://evil.example.com/cb"] }),
		).rejects.toMatchObject({
			error: "invalid_redirect_uri",
		})
	})

	it("returns an authorize request without PKCE S256 to the client as an error", async () => {
		const { client_id } = await service.register({ redirect_uris: [REDIRECT] })
		const result = await service.authorize({
			response_type: "code",
			client_id,
			redirect_uri: REDIRECT,
		})
		expect(result).toHaveProperty("redirect")
		expect(new URL((result as { redirect: string }).redirect).searchParams.get("error")).toBe(
			"invalid_request",
		)
	})

	it("refuses a signed request that was altered", () => {
		expect(() => service.readSignedRequest("e30.forged")).toThrow("invalid")
	})

	it("exchanges a code for tokens once, with the right PKCE verifier", async () => {
		const { client_id, code, redirect } = await connect(service)
		expect(redirect.searchParams.get("state")).toBe("xyz")
		expect(redirect.searchParams.get("iss")).toBe("https://api.test")

		const exchange = { grant_type: "authorization_code", code, client_id, redirect_uri: REDIRECT }
		await expect(service.token({ ...exchange, code_verifier: "wrong" })).rejects.toBeInstanceOf(
			OAuthError,
		)

		const { client_id: id2, code: code2 } = await connect(service)
		const tokens = await service.token({
			grant_type: "authorization_code",
			code: code2,
			client_id: id2,
			redirect_uri: REDIRECT,
			code_verifier: VERIFIER,
		})
		expect(tokens.token_type).toBe("Bearer")
		await expect(service.verifyAccessToken(tokens.access_token)).resolves.toMatchObject({ id: 1 })
		await expect(
			service.token({
				grant_type: "authorization_code",
				code: code2,
				client_id: id2,
				redirect_uri: REDIRECT,
				code_verifier: VERIFIER,
			}),
		).rejects.toMatchObject({ error: "invalid_grant" })
	})

	it("rotates refresh tokens and revokes the family when an old one is reused", async () => {
		const { client_id, code } = await connect(service)
		const first = await service.token({
			grant_type: "authorization_code",
			code,
			client_id,
			redirect_uri: REDIRECT,
			code_verifier: VERIFIER,
		})
		const second = await service.token({
			grant_type: "refresh_token",
			refresh_token: first.refresh_token,
			client_id,
		})
		await expect(service.verifyAccessToken(first.access_token)).resolves.toBeNull()
		await expect(service.verifyAccessToken(second.access_token)).resolves.toMatchObject({ id: 1 })

		await expect(
			service.token({ grant_type: "refresh_token", refresh_token: first.refresh_token, client_id }),
		).rejects.toMatchObject({ error: "invalid_grant" })
		await expect(service.verifyAccessToken(second.access_token)).resolves.toBeNull()
		await expect(
			service.token({
				grant_type: "refresh_token",
				refresh_token: second.refresh_token,
				client_id,
			}),
		).rejects.toMatchObject({ error: "invalid_grant" })
	})

	it("stops admitting a token when the user loses their admin roles", async () => {
		const { client_id, code } = await connect(service)
		const tokens = await service.token({
			grant_type: "authorization_code",
			code,
			client_id,
			redirect_uri: REDIRECT,
			code_verifier: VERIFIER,
		})
		fake.users.get(1)!.user.groups = []
		await expect(service.verifyAccessToken(tokens.access_token)).resolves.toBeNull()
	})

	it("refuses sign-in for a user without an admin role", async () => {
		fake.addUser(2, [])
		await expect(connect(service, "u2@example.com")).rejects.toThrow(SignInError)
	})

	it("admits a Board member without another admin role, for the library tools", async () => {
		fake.addUser(3, ["Board"])
		const { code } = await connect(service, "u3@example.com")
		expect(code).toEqual(expect.any(String))
	})

	it("locks out an email after five failed sign-ins", async () => {
		const { client_id } = await service.register({ redirect_uris: [REDIRECT] })
		const result = await service.authorize({
			response_type: "code",
			client_id,
			redirect_uri: REDIRECT,
			code_challenge: pkceChallenge(VERIFIER),
			code_challenge_method: "S256",
		})
		if ("redirect" in result) throw new Error(result.redirect)
		for (let i = 0; i < 5; i++) {
			await expect(
				service.signIn(result.request, "u1@example.com", "nope", "192.0.2.1"),
			).rejects.toThrow("don't match")
		}
		await expect(
			service.signIn(result.request, "u1@example.com", "pw", "192.0.2.1"),
		).rejects.toThrow("Too many")
	})

	it("counts concurrent sign-ins toward the limit before checking any password", async () => {
		const { client_id } = await service.register({ redirect_uris: [REDIRECT] })
		const result = await service.authorize({
			response_type: "code",
			client_id,
			redirect_uri: REDIRECT,
			code_challenge: pkceChallenge(VERIFIER),
			code_challenge_method: "S256",
		})
		if ("redirect" in result) throw new Error(result.redirect)
		const outcomes = await Promise.allSettled(
			Array.from({ length: 20 }, () =>
				service.signIn(result.request, "u1@example.com", "nope", "192.0.2.1"),
			),
		)
		const messages = outcomes.map((o) => (o.status === "rejected" ? String(o.reason) : "signed in"))
		expect(messages.filter((m) => m.includes("don't match"))).toHaveLength(5)
		expect(messages.filter((m) => m.includes("Too many"))).toHaveLength(15)
	})
})
