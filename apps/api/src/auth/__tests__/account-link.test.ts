import { accountLinkToken, decodeUid, encodeUid, isValidAccountLinkToken } from "../account-link"

process.env.OAUTH_SECRET = "test-secret"

const DAY = 24 * 3600_000
const user = { id: 7, password: "pbkdf2_sha256$1$salt$hash", lastLogin: null }

describe("account links", () => {
	it("accepts the user's own token for its purpose", () => {
		const token = accountLinkToken("activate", user)
		expect(isValidAccountLinkToken("activate", user, token)).toBe(true)
		expect(isValidAccountLinkToken("reset-password", user, token)).toBe(false)
		expect(isValidAccountLinkToken("activate", { ...user, id: 8 }, token)).toBe(false)
	})

	it("ends after three days, or when the user signs in or changes their password", () => {
		const old = accountLinkToken("reset-password", user, Date.now() - 4 * DAY)
		expect(isValidAccountLinkToken("reset-password", user, old)).toBe(false)

		const token = accountLinkToken("reset-password", user, Date.now() - 2 * DAY)
		expect(isValidAccountLinkToken("reset-password", user, token)).toBe(true)
		const signedIn = { ...user, lastLogin: "2026-12-25 12:00:00.000000" }
		expect(isValidAccountLinkToken("reset-password", signedIn, token)).toBe(false)
		const changed = { ...user, password: "pbkdf2_sha256$1$salt$other" }
		expect(isValidAccountLinkToken("reset-password", changed, token)).toBe(false)
	})

	it("refuses altered and malformed tokens", () => {
		const [issued, mac] = accountLinkToken("activate", user, Date.now() - 4 * DAY).split("-")
		const later = `${Date.now().toString(36)}-${mac}`
		for (const token of [later, `${issued}-`, "", "-", "nonsense"]) {
			expect(isValidAccountLinkToken("activate", user, token)).toBe(false)
		}
	})

	it("round-trips user ids and refuses anything else", () => {
		expect(decodeUid(encodeUid(1234))).toBe(1234)
		expect(decodeUid("")).toBeNull()
		expect(decodeUid("!!")).toBeNull()
	})
})
