/**
 * The public site's address as a browser reaches it, for links to published documents. In
 * production PUBLIC_NEXT_URL is the public address; locally it's Docker's internal one, so
 * NEXT_PUBLIC_SITE_URL overrides it. Undefined when neither is set (links are left out).
 */
export function publicSiteUrl(): string | undefined {
	return process.env.NEXT_PUBLIC_SITE_URL ?? process.env.PUBLIC_NEXT_URL
}
