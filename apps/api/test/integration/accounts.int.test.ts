import { ThrottlerStorage, ThrottlerStorageService } from "@nestjs/throttler"
import { eq } from "drizzle-orm"
import type { Application } from "express"
import request from "supertest"
import type { App } from "supertest/types"

import { authtoken, authUser, player } from "../../src/database"

import { createTestApp, TestApp } from "./support/app"
import { closeTestDb, resetDb, testDb } from "./support/db"
import { createUser } from "./support/factories"

const PASSWORD = "fairway-2027"
const signUp = {
	email: "new@example.com",
	first_name: "New",
	last_name: "Golfer",
	ghin: "",
	password: PASSWORD,
	re_password: PASSWORD,
}

describe("sign-in and accounts", () => {
	let t: TestApp
	let server: ReturnType<typeof request>
	// The per-IP request counts, fresh for each test.
	let throttled = new ThrottlerStorageService()
	const throttlerStorage = {
		increment: (...args: Parameters<ThrottlerStorageService["increment"]>) =>
			throttled.increment(...args),
	}

	beforeAll(async () => {
		t = await createTestApp({
			realTokens: true,
			overrides: [[ThrottlerStorage, throttlerStorage]],
		})
		// As in main.ts, so a test can choose the visitor's IP.
		;(t.app.getHttpAdapter().getInstance() as Application).set("trust proxy", 1)
		server = request(t.app.getHttpServer() as App)
	})

	beforeEach(async () => {
		await resetDb()
		throttled.onApplicationShutdown()
		throttled = new ThrottlerStorageService()
		t.mail.sendAccountActivation.mockReset().mockResolvedValue(undefined)
		t.mail.sendPasswordReset.mockReset().mockResolvedValue(undefined)
	})

	afterAll(async () => {
		throttled.onApplicationShutdown()
		await t.close()
		await closeTestDb()
	})

	const login = (email: string, password = PASSWORD) =>
		server.post("/auth/token/login/").send({ email, password })
	const cookieOf = (res: request.Response) =>
		(res.headers["set-cookie"] as unknown as string[]).find((c) => c.startsWith("access_token="))!
	const tokenOf = (res: request.Response) => /^access_token=([^;]*)/.exec(cookieOf(res))![1]
	const me = (token: string) => server.get("/auth/users/me/").set("Authorization", `Token ${token}`)
	const userRow = async (email: string) =>
		(await testDb().select().from(authUser).where(eq(authUser.email, email)))[0]
	/** The uid and token in the link last emailed by the mock. */
	const emailedLink = (mock: jest.Mock) => {
		const [, uid, token] = (mock.mock.lastCall as [string, string])[1].split("/")
		return { uid, token }
	}

	describe("login", () => {
		it("sets the token as an httponly cookie that signs the user in", async () => {
			const user = await createUser({ password: PASSWORD, roles: ["event-admin"] })

			const res = await login(user.email.toUpperCase())

			expect(res.status).toBe(200)
			expect(cookieOf(res)).toMatch(/HttpOnly/)
			expect(cookieOf(res)).toMatch(/SameSite=Lax/)
			expect(res.text).not.toContain(tokenOf(res))
			const current = await me(tokenOf(res))
			expect(current.body).toMatchObject({
				id: user.id,
				email: user.email,
				player_id: user.playerId,
				is_superuser: false,
				groups: [{ name: "Event Admin" }],
			})
			expect((await server.get("/me").set("Cookie", cookieOf(res).split(";")[0])).status).toBe(200)
		})

		it("reuses the user's token, also when two sign-ins race", async () => {
			const user = await createUser({ password: PASSWORD })
			const results = await Promise.all([login(user.email), login(user.email)])
			const tokens = [...results, await login(user.email)].map(tokenOf)
			expect(new Set(tokens).size).toBe(1)
		})

		it("records the sign-in and strengthens an old password hash", async () => {
			const user = await createUser({ password: PASSWORD })
			await login(user.email)
			const row = await userRow(user.email)
			expect(row.lastLogin).not.toBeNull()
			expect(row.password).toMatch(/^pbkdf2_sha256\$1000000\$/)
			expect((await login(user.email)).status).toBe(200)
		})

		it("refuses a wrong password, an unknown email, and an inactive user alike", async () => {
			const user = await createUser({ password: PASSWORD })
			const inactive = await createUser({ password: PASSWORD })
			await testDb().update(authUser).set({ isActive: 0 }).where(eq(authUser.id, inactive.id))

			for (const res of [
				await login(user.email, "wrong-password"),
				await login("nobody@example.com"),
				await login(inactive.email),
			]) {
				expect(res.status).toBe(400)
				expect(res.body).toEqual({
					non_field_errors: ["Unable to log in with provided credentials."],
				})
				expect(res.headers["set-cookie"]).toBeUndefined()
			}
		})

		it("stops guessing after five failures, without locking the member out elsewhere", async () => {
			const user = await createUser({ password: PASSWORD })
			const from = (ip: string, password?: string) =>
				login(user.email, password).set("X-Forwarded-For", ip)
			for (let i = 0; i < 5; i++) expect((await from("192.0.2.1", "wrong")).status).toBe(400)
			expect((await from("192.0.2.1")).status).toBe(429)
			expect((await from("192.0.2.2")).status).toBe(200)
		})

		it("refuses an email too long to be anyone's", async () => {
			expect((await login(`${"a".repeat(250)}@example.com`)).body).toHaveProperty("email")
		})

		it("ends access when the user is deactivated", async () => {
			const user = await createUser({ password: PASSWORD })
			const token = tokenOf(await login(user.email))
			await testDb().update(authUser).set({ isActive: 0 }).where(eq(authUser.id, user.id))
			expect((await me(token)).status).toBe(401)
		})
	})

	it("logs out: the token stops working and the cookie is cleared", async () => {
		const user = await createUser({ password: PASSWORD })
		const token = tokenOf(await login(user.email))

		const res = await server.post("/auth/token/logout/").set("Authorization", `Token ${token}`)

		expect(res.status).toBe(204)
		expect(tokenOf(res)).toBe("")
		expect((await me(token)).status).toBe(401)
		expect(await testDb().select().from(authtoken)).toHaveLength(0)
		expect((await server.post("/auth/token/logout/")).status).toBe(204)
	})

	describe("sign-up", () => {
		it("creates an inactive user and player, activated by the emailed link", async () => {
			const res = await server.post("/auth/users/").send(signUp)

			expect(res.status).toBe(201)
			const user = await userRow(signUp.email)
			expect(user).toMatchObject({ username: signUp.email, isActive: 0, isStaff: 0 })
			const [row] = await testDb().select().from(player).where(eq(player.userId, user.id))
			expect(row).toMatchObject({ firstName: "New", ghin: null, isMember: 0, tee: "Club" })
			expect((await login(signUp.email)).status).toBe(400)

			expect(t.mail.sendAccountActivation).toHaveBeenCalledTimes(1)
			const link = emailedLink(t.mail.sendAccountActivation)
			const altered = { ...link, token: `${link.token}x` }
			expect((await server.post("/auth/users/activation/").send(altered)).status).toBe(400)
			expect((await server.post("/auth/users/activation/").send(link)).status).toBe(204)
			expect((await login(signUp.email)).status).toBe(200)
			// Once they have signed in, the link can't reactivate an account an admin turned off.
			expect((await server.post("/auth/users/activation/").send(link)).status).toBe(400)
		})

		it("refuses an email or GHIN already in use, and a short password", async () => {
			const user = await createUser()
			await testDb().update(player).set({ ghin: "1234567" }).where(eq(player.id, user.playerId))
			const post = (body: object) => server.post("/auth/users/").send({ ...signUp, ...body })

			expect((await post({ email: user.email })).body).toEqual({
				email: ["user with that email already exists"],
			})
			expect((await post({ ghin: "1234567" })).body).toEqual({
				ghin: ["ghin is already associated with a player"],
			})
			const short = await post({ password: "short" })
			expect(short.status).toBe(400)
			expect(short.body).toHaveProperty("password")
			expect(t.mail.sendAccountActivation).not.toHaveBeenCalled()
		})

		it("refuses the email of a player who has no user", async () => {
			const user = await createUser()
			await testDb().update(authUser).set({ email: "other@example.com" })
			const res = await server.post("/auth/users/").send({ ...signUp, email: user.email })
			expect(res.status).toBe(400)
			expect(await testDb().select().from(authUser)).toHaveLength(1)
		})

		it("creates nothing when the email can't be sent, so they can try again", async () => {
			t.mail.sendAccountActivation.mockRejectedValueOnce(new Error("mail is down"))
			expect((await server.post("/auth/users/").send(signUp)).status).toBe(500)
			expect(await testDb().select().from(authUser)).toHaveLength(0)
			expect((await server.post("/auth/users/").send(signUp)).status).toBe(201)
		})
	})

	it("limits sign-ups and password reset requests per IP", async () => {
		for (const path of ["/auth/users/", "/auth/users/reset_password/"]) {
			const post = (ip: string) => server.post(path).set("X-Forwarded-For", ip).send({})
			for (let i = 0; i < 5; i++) expect((await post("192.0.2.1")).status).toBe(400)
			const refused = await post("192.0.2.1")
			expect(refused.status).toBe(429)
			expect(refused.body).toEqual({
				non_field_errors: ["Too many tries. Try again in an hour."],
			})
			expect((await post("192.0.2.2")).status).toBe(400)
		}
	})

	describe("passwords", () => {
		it("resets a password with the emailed link, once", async () => {
			const user = await createUser({ password: PASSWORD })
			const oldToken = tokenOf(await login(user.email))
			await server.post("/auth/users/reset_password/").send({ email: user.email })
			const link = emailedLink(t.mail.sendPasswordReset)
			const confirm = () =>
				server
					.post("/auth/users/reset_password_confirm/")
					.send({ ...link, new_password: "back-nine-2027", re_new_password: "back-nine-2027" })

			expect((await server.post("/auth/users/activation/").send(link)).status).toBe(400)
			expect((await confirm()).status).toBe(204)
			expect((await me(oldToken)).status).toBe(401)
			expect((await login(user.email)).status).toBe(400)
			expect((await login(user.email, "back-nine-2027")).status).toBe(200)
			expect((await confirm()).body).toEqual({ token: ["This link is invalid or has expired."] })
		})

		it("answers the same for an email without an active account, and sends nothing", async () => {
			const inactive = await createUser({ password: PASSWORD })
			await testDb().update(authUser).set({ isActive: 0 }).where(eq(authUser.id, inactive.id))
			for (const email of ["nobody@example.com", inactive.email]) {
				const res = await server.post("/auth/users/reset_password/").send({ email })
				expect(res.status).toBe(204)
			}
			expect(t.mail.sendPasswordReset).not.toHaveBeenCalled()
		})

		it("changes the signed-in user's password, given the current one", async () => {
			const user = await createUser({ password: PASSWORD })
			const token = tokenOf(await login(user.email))
			const change = (current_password: string) =>
				server
					.post("/auth/users/set_password/")
					.set("Authorization", `Token ${token}`)
					.send({ current_password, new_password: "back-nine-2027" })

			expect((await change("wrong")).body).toEqual({ current_password: ["Invalid password."] })
			expect((await me(token)).status).toBe(200)
			const changed = await change(PASSWORD)
			expect(changed.status).toBe(204)
			expect((await me(token)).status).toBe(401)
			expect((await me(tokenOf(changed))).status).toBe(200)
			expect((await login(user.email, "back-nine-2027")).status).toBe(200)
			expect((await server.post("/auth/users/set_password/").send({})).status).toBe(401)
		})
	})
})
