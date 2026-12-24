import { hasAdminRole } from "@repo/domain/functions"
import type { AdminRole, DjangoUser } from "@repo/domain/types"

/** Each role's own area of the admin. */
const ROLE_AREAS: [AdminRole, string][] = [
	["club-admin", "/club"],
	["event-admin", "/events"],
	["board", "/library"],
	["payouts", "/payouts"],
	["starter", "/check-in"],
]

/**
 * Where a user lands by default: the dashboard for a superuser or anyone with more than one
 * area, the one area otherwise, and /restricted with none.
 */
export function landingPageFor(user: DjangoUser): string {
	if (user.isSuperuser) return "/"
	const areas = ROLE_AREAS.filter(([role]) => hasAdminRole(user, [role])).map(([, path]) => path)
	if (areas.length === 0) return "/restricted"
	return areas.length === 1 ? areas[0] : "/"
}

/**
 * Where to go after signing in: the page the user was sent away from, if it is a local deep
 * link, otherwise their landing page. "/" and the sign-in page itself are not deep links.
 */
export function afterSignIn(user: DjangoUser, returnUrl: string | null): string {
	const isDeepLink =
		!!returnUrl &&
		returnUrl.startsWith("/") &&
		!returnUrl.startsWith("//") &&
		!returnUrl.startsWith("/\\") &&
		returnUrl !== "/" &&
		!returnUrl.startsWith("/sign-in")
	return isDeepLink ? returnUrl : landingPageFor(user)
}

/** A full page load, so the new session cookie is sent and no cached redirect is reused. */
export function hardNavigate(url: string): void {
	window.location.replace(url)
}
