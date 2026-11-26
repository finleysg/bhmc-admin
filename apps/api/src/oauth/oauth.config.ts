/** Settings for the API's OAuth authorization server, read from the environment. */
export interface OAuthConfig {
	/** The API's public origin (e.g. https://api.bhmc.org): the OAuth issuer. */
	issuer: string
	/** The MCP endpoint's URL: the protected resource tokens are issued for. */
	resource: string
	/** Signs the sign-in form's hidden authorization request. */
	secret: string
}

export function oauthConfig(): OAuthConfig {
	const publicUrl = process.env.PUBLIC_API_URL
	const secret = process.env.OAUTH_SECRET
	if (!publicUrl || !secret) {
		throw new Error("PUBLIC_API_URL and OAUTH_SECRET must be set for OAuth and MCP")
	}
	const url = new URL(publicUrl)
	if (url.pathname !== "/" || url.search) {
		throw new Error("PUBLIC_API_URL must be an origin with no path, e.g. https://api.bhmc.org")
	}
	return { issuer: url.origin, resource: `${url.origin}/mcp`, secret }
}
