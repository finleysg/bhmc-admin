import { hashDjangoPassword, isOutdatedHash, verifyDjangoPassword } from "../django-password"

// Made by Django: make_password("correct horse", salt="Rl3nT8xq0bYp")
const DJANGO_HASH =
	"pbkdf2_sha256$1000000$Rl3nT8xq0bYp$+T+OZYY8wJclYm1I/G84NU47mu2SlXne6ENyS5Kke6M="

describe("verifyDjangoPassword", () => {
	it("accepts the password a Django hash was made from", async () => {
		await expect(verifyDjangoPassword("correct horse", DJANGO_HASH)).resolves.toBe(true)
	})

	it("refuses any other password", async () => {
		await expect(verifyDjangoPassword("correct horsE", DJANGO_HASH)).resolves.toBe(false)
	})

	it("never matches an unusable password or another hasher", async () => {
		await expect(verifyDjangoPassword("", "!")).resolves.toBe(false)
		await expect(verifyDjangoPassword("x", "!abc")).resolves.toBe(false)
		await expect(
			verifyDjangoPassword("x", "argon2$argon2id$v=19$m=102400,t=2,p=8$abc$def"),
		).resolves.toBe(false)
	})
})

describe("hashDjangoPassword", () => {
	it("makes a salted hash that verifies and isn't outdated", async () => {
		const hash = await hashDjangoPassword("correct horse")
		expect(hash).toMatch(/^pbkdf2_sha256\$1000000\$/)
		expect(hash).not.toBe(await hashDjangoPassword("correct horse"))
		await expect(verifyDjangoPassword("correct horse", hash)).resolves.toBe(true)
		expect(isOutdatedHash(hash)).toBe(false)
	})

	it("calls a hash with fewer iterations outdated", () => {
		expect(isOutdatedHash("pbkdf2_sha256$216000$salt$hash")).toBe(true)
	})
})
