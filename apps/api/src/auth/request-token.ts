import type { Request } from "express"

/** The sign-in token sent as the `access_token` cookie or an Authorization header. */
export function requestToken(req: Request): string | null {
	// Try cookie first
	if (req.cookies?.access_token) {
		return req.cookies.access_token as string
	}

	// Fallback to Authorization header
	const auth = req.headers["authorization"] || req.headers["Authorization"]
	if (!auth || Array.isArray(auth)) return null

	const parts = auth.split(" ")
	if (parts.length !== 2) return null

	const [scheme, token] = parts
	if (!/^(Token|Bearer)$/i.test(scheme)) return null

	return token
}
