/** Hosted Claude apps (claude.ai, the desktop and mobile apps) return here after sign-in. */
const HOSTED_CALLBACKS = [
	"https://claude.ai/api/mcp/auth_callback",
	"https://claude.com/api/mcp/auth_callback",
]

/**
 * Only Claude's hosted callback and loopback addresses (Claude Code and other local
 * clients) may receive authorization codes, so no other site can obtain an operator's
 * token by registering a client.
 */
export function isAllowedRedirectUri(value: string): boolean {
	if (HOSTED_CALLBACKS.includes(value)) return true
	let url: URL
	try {
		url = new URL(value)
	} catch {
		return false
	}
	return (
		url.protocol === "http:" &&
		["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
		!url.username &&
		!url.password &&
		!url.hash
	)
}
