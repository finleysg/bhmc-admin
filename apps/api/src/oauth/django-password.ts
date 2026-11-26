import { pbkdf2 } from "crypto"
import { promisify } from "util"

import { safeEqual } from "./crypto"

const pbkdf2Async = promisify(pbkdf2)

/**
 * Checks a password against a Django password hash. Only Django's default hasher,
 * `pbkdf2_sha256$<iterations>$<salt>$<base64 hash>`, is supported; any other hash
 * (including Django's unusable "!" password) never matches.
 */
export async function verifyDjangoPassword(password: string, encoded: string): Promise<boolean> {
	const [algorithm, iterations, salt, hash] = encoded.split("$")
	if (algorithm !== "pbkdf2_sha256" || !iterations || !salt || !hash) return false
	const rounds = Number(iterations)
	if (!Number.isInteger(rounds) || rounds < 1) return false
	const expected = Buffer.from(hash, "base64")
	const actual = await pbkdf2Async(password, salt, rounds, expected.length, "sha256")
	return safeEqual(actual.toString("base64"), hash)
}
