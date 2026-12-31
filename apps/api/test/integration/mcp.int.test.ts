import { createHash, randomBytes } from "crypto"
import { eq } from "drizzle-orm"
import request from "supertest"
import type { App } from "supertest/types"

import { adminAuditEntry, eventFee, feeType, refund, registrationSlot } from "../../src/database"
import { LibraryService } from "../../src/library"
import { createTestApp, TestApp } from "./support/app"
import { closeTestDb, resetDb, testDb } from "./support/db"
import { createEvent, createRegistration, createUser, payFee, TestUser } from "./support/factories"

const REDIRECT = "https://claude.ai/api/mcp/auth_callback"
const PASSWORD = "fairway-2027"

interface Tokens {
	access_token: string
	refresh_token: string
	token_type: string
	expires_in: number
}

/** Parses a JSON-RPC response sent as JSON or as a server-sent event. */
function rpcBody(res: request.Response): { result?: unknown; error?: { message: string } } {
	const text = res.text
	if (res.headers["content-type"]?.includes("text/event-stream")) {
		const data = text
			.split("\n")
			.filter((line) => line.startsWith("data: "))
			.map((line) => line.slice(6))
			.join("")
		return JSON.parse(data) as { result?: unknown }
	}
	return JSON.parse(text) as { result?: unknown }
}

describe("MCP over OAuth", () => {
	let t: TestApp
	let server: ReturnType<typeof request>

	beforeAll(async () => {
		t = await createTestApp()
		server = request(t.app.getHttpServer() as App)
	})

	beforeEach(async () => {
		await resetDb()
	})

	afterAll(async () => {
		await t.close()
		await closeTestDb()
	})

	/** Registers a client and runs the authorization code flow with PKCE for the user. */
	async function connect(user: TestUser, password = PASSWORD) {
		const reg = await server
			.post("/oauth/register")
			.send({ redirect_uris: [REDIRECT], client_name: "Claude" })
		expect(reg.status).toBe(201)
		const clientId = (reg.body as { client_id: string }).client_id

		const verifier = randomBytes(32).toString("base64url")
		const challenge = createHash("sha256").update(verifier).digest("base64url")
		const page = await server.get("/oauth/authorize").query({
			response_type: "code",
			client_id: clientId,
			redirect_uri: REDIRECT,
			code_challenge: challenge,
			code_challenge_method: "S256",
			state: "s1",
			resource: "https://api.test/mcp",
		})
		expect(page.status).toBe(200)
		expect(page.text).toContain("Claude")
		const signed = /name="request" value="([^"]+)"/.exec(page.text)![1]

		const signIn = await server
			.post("/oauth/authorize")
			.type("form")
			.send({ request: signed, email: user.email, password })
		return { clientId, verifier, signIn }
	}

	async function tokensFor(user: TestUser): Promise<{ clientId: string; tokens: Tokens }> {
		const { clientId, verifier, signIn } = await connect(user)
		expect(signIn.status).toBe(302)
		const location = new URL(signIn.headers.location)
		expect(`${location.origin}${location.pathname}`).toBe(REDIRECT)
		expect(location.searchParams.get("state")).toBe("s1")

		const res = await server
			.post("/oauth/token")
			.type("form")
			.send({
				grant_type: "authorization_code",
				code: location.searchParams.get("code"),
				code_verifier: verifier,
				client_id: clientId,
				redirect_uri: REDIRECT,
				resource: "https://api.test/mcp",
			})
		expect(res.status).toBe(200)
		return { clientId, tokens: res.body as Tokens }
	}

	let rpcId = 0
	function mcp(token: string | undefined, method: string, params: object = {}) {
		const req = server
			.post("/mcp")
			.set("Accept", "application/json, text/event-stream")
			.set("Content-Type", "application/json")
		if (token) req.set("Authorization", `Bearer ${token}`)
		return req.send({ jsonrpc: "2.0", id: ++rpcId, method, params })
	}

	async function toolNames(token: string): Promise<string[]> {
		const res = await mcp(token, "tools/list")
		expect(res.status).toBe(200)
		return (rpcBody(res).result as { tools: { name: string }[] }).tools.map((x) => x.name)
	}

	async function callTool(token: string, name: string, args: object) {
		const res = await mcp(token, "tools/call", { name, arguments: args })
		expect(res.status).toBe(200)
		const result = rpcBody(res).result as { isError?: boolean; content: { text: string }[] }
		return { isError: result.isError ?? false, text: result.content[0].text }
	}

	it("publishes discovery documents for the resource and the authorization server", async () => {
		const resource = await server.get("/.well-known/oauth-protected-resource/mcp")
		expect(resource.body).toMatchObject({
			resource: "https://api.test/mcp",
			authorization_servers: ["https://api.test"],
		})
		const as = await server.get("/.well-known/oauth-authorization-server")
		expect(as.body).toMatchObject({
			issuer: "https://api.test",
			token_endpoint: "https://api.test/oauth/token",
			registration_endpoint: "https://api.test/oauth/register",
			code_challenge_methods_supported: ["S256"],
		})
	})

	it("challenges an MCP request without a token with the resource metadata URL", async () => {
		const res = await mcp(undefined, "tools/list")
		expect(res.status).toBe(401)
		expect(res.headers["www-authenticate"]).toBe(
			'Bearer resource_metadata="https://api.test/.well-known/oauth-protected-resource/mcp"',
		)
	})

	it("refuses to register a redirect URI outside the allowlist", async () => {
		const res = await server
			.post("/oauth/register")
			.send({ redirect_uris: ["https://evil.example/cb"] })
		expect(res.status).toBe(400)
		expect(res.body).toMatchObject({ error: "invalid_redirect_uri" })
	})

	it("signs in an Event Admin and offers them the event tools", async () => {
		const user = await createUser({ roles: ["event-admin"], password: PASSWORD })
		const { tokens } = await tokensFor(user)

		const init = await mcp(tokens.access_token, "initialize", {
			protocolVersion: "2025-06-18",
			capabilities: {},
			clientInfo: { name: "test", version: "1" },
		})
		expect(init.status).toBe(200)
		expect(rpcBody(init).result).toMatchObject({ serverInfo: { name: "bhmc-admin" } })

		expect(await toolNames(tokens.access_token)).toEqual(
			expect.arrayContaining([
				"whoami",
				"get_event_readiness",
				"change_season_fee",
				"roll_forward_season",
			]),
		)
		const whoami = await callTool(tokens.access_token, "whoami", {})
		expect(JSON.parse(whoami.text)).toMatchObject({ id: user.id, roles: ["event-admin"] })
	})

	it("offers a Club Admin only the tools their role allows", async () => {
		const user = await createUser({ roles: ["club-admin"], password: PASSWORD })
		const { tokens } = await tokensFor(user)
		expect(await toolNames(tokens.access_token)).toEqual([
			"whoami",
			"list_documents",
			"update_document",
			"list_club_documents",
			"set_club_document",
			"update_club_document_code",
			"list_photos",
			"update_photo",
			"list_tags",
			"rename_tag",
			"delete_tag",
			"list_page_content",
			"update_page_content",
			"list_contact_messages",
			"get_membership_report",
			"find_players",
			"list_aces",
			"save_ace",
			"delete_ace",
			"list_board_members",
			"save_board_member",
			"delete_board_member",
			"list_dam_cup",
			"save_dam_cup",
			"delete_dam_cup",
			"list_policies",
			"save_policy",
			"delete_policy",
		])
	})

	it("signs in a Board member with only the library tools, within folder visibility", async () => {
		const admin = await createUser({ roles: ["board", "document-admin"] })
		const member = await createUser({ roles: ["board", "club-admin"], password: PASSWORD })
		const outsider = await createUser({ roles: ["board"], password: PASSWORD })

		// A folder restricted to Club Admin, holding one file.
		const folder = await t.http(admin).post("/library/folders").send({ name: "Finance" })
		const folderId = (folder.body as { id: number }).id
		await t
			.http(admin)
			.put(`/library/folders/${folderId}/access`)
			.send({ restricted: true, roles: ["club-admin"] })
		const up = await t
			.http(admin)
			.post(`/library/folders/${folderId}/files`)
			.attach("file", Buffer.from("The greens budget is approved"), "Budget.txt")
		const fileId = (up.body as { id: number }).id
		await t.app.get(LibraryService).textIndexingIdle()

		const other = (await tokensFor(outsider)).tokens.access_token
		const names = await toolNames(other)
		expect(names[0]).toBe("whoami")
		expect(names.slice(1).every((n) => n.includes("library"))).toBe(true)

		const { tokens } = await tokensFor(member)

		const found = await callTool(tokens.access_token, "search_library", { query: "greens" })
		expect(JSON.parse(found.text)).toMatchObject([{ file: { id: fileId } }])
		const text = await callTool(tokens.access_token, "get_library_file_text", { fileId })
		expect(JSON.parse(text.text)).toMatchObject({ text: "The greens budget is approved" })

		const tagged = await callTool(tokens.access_token, "set_library_file_tags", {
			fileId,
			tags: ["budget"],
			apply: true,
		})
		expect(tagged.isError).toBe(false)
		const [entry] = await testDb()
			.select()
			.from(adminAuditEntry)
			.where(eq(adminAuditEntry.operation, "library.file.tags"))
		expect(entry).toMatchObject({ actorId: member.id, client: "mcp" })

		const none = await callTool(other, "search_library", { query: "greens" })
		expect(JSON.parse(none.text)).toEqual([])
		const hidden = await callTool(other, "get_library_file_text", { fileId })
		expect(hidden).toMatchObject({ isError: true })
		expect(hidden.text).toContain("File not found")
	})

	it("refuses sign-in to a member without an admin role, and a wrong password", async () => {
		const member = await createUser({ password: PASSWORD })
		const refused = (await connect(member)).signIn
		expect(refused.status).toBe(401)
		expect(refused.text).toContain("Only Event Admins, Club Admins, and Board members")

		const admin = await createUser({ roles: ["event-admin"], password: PASSWORD })
		const wrong = (await connect(admin, "not-it")).signIn
		expect(wrong.status).toBe(401)
		expect(wrong.text).toContain("don&#39;t match")
	})

	it("reads a season's payments and each event report", async () => {
		const user = await createUser({ roles: ["event-admin", "club-admin"], password: PASSWORD })
		const { tokens } = await tokensFor(user)
		const read = async (name: string, args: object) => {
			const result = await callTool(tokens.access_token, name, args)
			expect(result).toMatchObject({ isError: false })
			return JSON.parse(result.text) as unknown
		}
		const [ev, empty] = [await createEvent({ teeTimeSplits: "8" }), await createEvent()]
		await createEvent({ season: 2026 })
		const signUp = await createEvent({ season: 2028, eventType: "R", teeTimeSplits: "8" })
		const players = [await createUser(), await createUser(), await createUser()]
		const { slotIds } = await createRegistration(ev.id, players)
		await payFee(ev.id, players[0], slotIds[0])
		const refunded = await payFee(ev.id, players[1], slotIds[1])
		await payFee(ev.id, players[2], slotIds[2], { code: "Cash" })
		await testDb()
			.insert(refund)
			.values(
				["re_1", "pending-1"].map((refundCode) => ({
					refundCode,
					refundAmount: "15.74",
					confirmed: 1,
					refundDate: "2027-05-06 02:00:00",
					issuerId: user.id,
					paymentId: refunded.paymentId,
				})),
			)

		const totals = {
			onlinePayments: 2,
			amountPaid: 30,
			transactionFees: 1.48,
			refunds: 1,
			amountRefunded: 15.74,
			otherPayments: 1,
			amounts: { "15.00": 2 },
		}
		expect(await read("get_season_payments", { season: 2027 })).toMatchObject({
			season: 2027,
			totals,
			events: [
				{ eventId: ev.id, startDate: "2027-05-05", ...totals },
				{ eventId: empty.id, onlinePayments: 0, amounts: {} },
			],
		})

		expect(await read("get_event_payments", { eventId: ev.id, search: "cash" })).toMatchObject({
			total: 1,
			items: [{ paymentCode: "Cash", amountPaid: 15 }],
		})
		const finances = await read("get_event_finances", { eventId: ev.id })
		expect(finances).toMatchObject({ eventId: ev.id })
		expect(JSON.stringify(finances)).not.toContain("entries")
		expect(await read("get_event_report", { eventId: ev.id })).toMatchObject({ total: 3 })
		await createRegistration(signUp.id, [players[0]])
		expect(await read("get_membership_report", { eventId: signUp.id })).toMatchObject({
			total: 1,
			items: [{ type: "New" }],
		})
		const weeknight = await callTool(tokens.access_token, "get_membership_report", {
			eventId: ev.id,
		})
		expect(weeknight).toMatchObject({ isError: true })
		expect(weeknight.text).toContain("not a season registration")
		expect(await read("get_event_change_log", { eventId: ev.id })).toMatchObject({ total: 0 })
		expect(await read("get_event_skins", { eventId: ev.id })).toEqual([])
		expect(await read("get_event_notes", { eventId: ev.id })).toEqual([])

		const missing = await callTool(tokens.access_token, "get_event_payments", { eventId: 999999 })
		expect(missing).toMatchObject({ isError: true })
		expect(missing.text).toContain("does not exist")
	})

	it("previews a season fee change without apply and audits the applied change as mcp", async () => {
		const user = await createUser({ roles: ["event-admin"], password: PASSWORD })
		const { tokens } = await tokensFor(user)
		const [ft] = await testDb()
			.insert(feeType)
			.values({ name: "Cart Fee", code: "CAR", payout: "Passthru", restriction: "None" })
		const ev = await createEvent({ season: 2027 })
		const [fee] = await testDb().insert(eventFee).values({
			eventId: ev.id,
			feeTypeId: ft.insertId,
			amount: "14.00",
			isRequired: 0,
			displayOrder: 9,
		})
		const amount = async () =>
			(await testDb().select().from(eventFee).where(eq(eventFee.id, fee.insertId)))[0].amount
		const args = { season: 2027, feeType: "Cart Fee", fromAmount: 14, toAmount: 15 }

		const preview = await callTool(tokens.access_token, "change_season_fee", args)
		expect(preview.isError).toBe(false)
		expect(JSON.parse(preview.text)).toMatchObject({ dryRun: true })
		expect(await amount()).toBe("14.00")

		const applied = await callTool(tokens.access_token, "change_season_fee", {
			...args,
			apply: true,
		})
		expect(applied.isError).toBe(false)
		expect(await amount()).toBe("15.00")
		const audit = await testDb().select().from(adminAuditEntry)
		expect(audit.length).toBeGreaterThan(0)
		expect(audit.every((a) => a.client === "mcp" && a.actorId === user.id)).toBe(true)
	})

	it("previews replacing a player without apply and audits the replace as mcp", async () => {
		const user = await createUser({ roles: ["event-admin"], password: PASSWORD })
		const { tokens } = await tokensFor(user)
		const ev = await createEvent()
		const [me, partner, sub] = [await createUser(), await createUser(), await createUser()]
		const reg = await createRegistration(ev.id, [me, partner])
		const args = {
			eventId: ev.id,
			registrationId: reg.id,
			slotId: reg.slotIds[1],
			playerId: sub.playerId,
		}
		const playerIn = async () =>
			(
				await testDb()
					.select()
					.from(registrationSlot)
					.where(eq(registrationSlot.id, reg.slotIds[1]))
			)[0].playerId

		const preview = await callTool(tokens.access_token, "replace_player", args)
		expect(preview.isError).toBe(false)
		expect(JSON.parse(preview.text)).toMatchObject({
			dryRun: true,
			from: `${partner.firstName} ${partner.lastName}`,
			to: `${sub.firstName} ${sub.lastName}`,
		})
		expect(await playerIn()).toBe(partner.playerId)

		const applied = await callTool(tokens.access_token, "replace_player", { ...args, apply: true })
		expect(applied.isError).toBe(false)
		expect(await playerIn()).toBe(sub.playerId)
		const [audit] = await testDb().select().from(adminAuditEntry)
		expect(audit).toMatchObject({
			operation: "registration.player.replace",
			client: "mcp",
			actorId: user.id,
		})
	})

	it("previews adding players, then adds them audited as mcp", async () => {
		const user = await createUser({ roles: ["event-admin"], password: PASSWORD })
		const { tokens } = await tokensFor(user)
		const ev = await createEvent({ canChoose: 0 })
		const guest = await createUser()
		const args = { eventId: ev.id, players: [{ playerId: guest.playerId }], collectPayment: false }

		const preview = await callTool(tokens.access_token, "add_event_players", args)
		expect(preview.isError).toBe(false)
		expect(JSON.parse(preview.text)).toMatchObject({
			dryRun: true,
			registeredTo: `${guest.firstName} ${guest.lastName}`,
			slotsBecome: "reserved",
			players: [{ fees: [{ amount: 15 }] }],
			eventFees: [{ isRequired: true }],
		})
		expect(await testDb().select().from(registrationSlot)).toHaveLength(0)

		const applied = await callTool(tokens.access_token, "add_event_players", {
			...args,
			apply: true,
		})
		expect(applied.isError).toBe(false)
		const [slot] = await testDb().select().from(registrationSlot)
		expect(slot).toMatchObject({ playerId: guest.playerId, status: "R" })
		const [audit] = await testDb().select().from(adminAuditEntry)
		expect(audit).toMatchObject({ operation: "registration.players.add", client: "mcp" })
	})

	it("rotates refresh tokens, revokes the grant when an old one is reused", async () => {
		const user = await createUser({ roles: ["event-admin"], password: PASSWORD })
		const { clientId, tokens } = await tokensFor(user)
		const refresh = (token: string) =>
			server
				.post("/oauth/token")
				.type("form")
				.send({ grant_type: "refresh_token", refresh_token: token, client_id: clientId })

		const next = await refresh(tokens.refresh_token)
		expect(next.status).toBe(200)
		const rotated = next.body as Tokens
		expect((await mcp(tokens.access_token, "tools/list")).status).toBe(401)
		expect((await mcp(rotated.access_token, "tools/list")).status).toBe(200)

		const reused = await refresh(tokens.refresh_token)
		expect(reused.status).toBe(400)
		expect(reused.body).toMatchObject({ error: "invalid_grant" })
		const revoked = await mcp(rotated.access_token, "tools/list")
		expect(revoked.status).toBe(401)
		expect(revoked.headers["www-authenticate"]).toContain('error="invalid_token"')
	})

	it("leaves no live token when the same refresh token is presented twice at once", async () => {
		const user = await createUser({ roles: ["event-admin"], password: PASSWORD })
		for (let round = 0; round < 5; round++) {
			const { clientId, tokens } = await tokensFor(user)
			const refresh = () =>
				server.post("/oauth/token").type("form").send({
					grant_type: "refresh_token",
					refresh_token: tokens.refresh_token,
					client_id: clientId,
				})

			const results = await Promise.all([refresh(), refresh()])

			// One rotates; the other is a replay, which revokes the grant, including the
			// pair the first was issued, however the two interleave.
			expect(results.map((r) => r.status).sort()).toEqual([200, 400])
			const issued = results.find((r) => r.status === 200)!.body as Tokens
			expect((await mcp(issued.access_token, "tools/list")).status).toBe(401)
		}
	})

	it("stops a connected user's token working once they lose their admin role", async () => {
		const user = await createUser({ roles: ["event-admin"], password: PASSWORD })
		const { tokens } = await tokensFor(user)
		await testDb().execute(`DELETE FROM auth_user_groups WHERE user_id = ${user.id}`)
		expect((await mcp(tokens.access_token, "tools/list")).status).toBe(401)
	})
})
