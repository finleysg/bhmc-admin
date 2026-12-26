import { pbkdf2, randomBytes } from "crypto"
import { promisify } from "util"

import { safeEqual } from "../oauth/crypto"

const pbkdf2Async = promisify(pbkdf2)

/** Django 5.2's default. Keep them equal while Django can still sign users in to its admin. */
const ITERATIONS = 1_000_000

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

/** Matches no password, and takes as long to check as a real hash. */
export const UNMATCHABLE_HASH = `pbkdf2_sha256$${ITERATIONS}$none$${Buffer.alloc(32).toString("base64")}`

/** Hashes a password in Django's default format, so Django can still check it. */
export async function hashDjangoPassword(password: string): Promise<string> {
	const salt = randomBytes(16).toString("hex")
	const hash = await pbkdf2Async(password, salt, ITERATIONS, 32, "sha256")
	return `pbkdf2_sha256$${ITERATIONS}$${salt}$${hash.toString("base64")}`
}

/** True for a hash made with fewer iterations than today's, to be replaced at the next sign-in. */
export function isOutdatedHash(encoded: string): boolean {
	return Number(encoded.split("$")[1]) < ITERATIONS
}
