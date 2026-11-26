import { verifyDjangoPassword } from "../django-password"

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
