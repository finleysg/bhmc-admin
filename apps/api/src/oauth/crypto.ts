import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto"

/** A random, URL-safe secret (codes, tokens, client ids). */
export function randomToken(bytes = 32): string {
	return randomBytes(bytes).toString("base64url")
}

/** Codes and tokens are stored only as their SHA-256 hash. */
export function sha256(value: string): string {
	return createHash("sha256").update(value).digest("hex")
}

/** PKCE S256: BASE64URL(SHA256(code_verifier)). */
export function pkceChallenge(verifier: string): string {
	return createHash("sha256").update(verifier).digest("base64url")
}

export function safeEqual(a: string, b: string): boolean {
	const x = Buffer.from(a)
	const y = Buffer.from(b)
	return x.length === y.length && timingSafeEqual(x, y)
}

/** `<base64url json>.<hmac>`: tamper-proof, not secret. */
export function sign(payload: object, secret: string): string {
	const body = Buffer.from(JSON.stringify(payload)).toString("base64url")
	return `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`
}

/** The payload of a value made by `sign`, or null if it was altered. */
export function verifySigned<T>(value: string, secret: string): T | null {
	const [body, mac] = value.split(".")
	if (!body || !mac) return null
	if (!safeEqual(mac, createHmac("sha256", secret).update(body).digest("base64url"))) return null
	try {
		return JSON.parse(Buffer.from(body, "base64url").toString()) as T
	} catch {
		return null
	}
}
