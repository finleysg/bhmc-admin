import { createHmac } from "crypto"

import type { AuthUserRow } from "../database"
import { safeEqual } from "../oauth/crypto"

/** What an emailed link lets its holder do. A link for one purpose can't be used for the other. */
export type AccountLinkPurpose = "activate" | "reset-password"

/** Django's PASSWORD_RESET_TIMEOUT default. */
const TTL_MS = 3 * 24 * 3600_000

type LinkUser = Pick<AuthUserRow, "id" | "password" | "lastLogin">

/** The user id as it appears in emailed links. */
export const encodeUid = (id: number) => Buffer.from(String(id)).toString("base64url")

export function decodeUid(uid: string): number | null {
	const id = Number(Buffer.from(uid, "base64url").toString())
	return Number.isInteger(id) && id > 0 ? id : null
}

/**
 * The token in an emailed link: `<issued at, ms, base 36>-<hmac>`. Nothing is stored. The HMAC
 * covers the password hash and last sign-in, so changing the password or signing in ends it.
 */
export function accountLinkToken(
	purpose: AccountLinkPurpose,
	user: LinkUser,
	issuedAt = Date.now(),
): string {
	const secret = process.env.OAUTH_SECRET
	if (!secret) throw new Error("OAUTH_SECRET must be set for account emails")
	const issued = issuedAt.toString(36)
	const mac = createHmac("sha256", secret)
		.update(
			JSON.stringify(["account-link", purpose, issued, user.id, user.password, user.lastLogin]),
		)
		.digest("base64url")
	return `${issued}-${mac}`
}

export function isValidAccountLinkToken(
	purpose: AccountLinkPurpose,
	user: LinkUser,
	token: string,
): boolean {
	const issuedAt = parseInt(token.split("-")[0], 36)
	if (!Number.isSafeInteger(issuedAt)) return false
	if (Date.now() - issuedAt > TTL_MS) return false
	return safeEqual(token, accountLinkToken(purpose, user, issuedAt))
}
