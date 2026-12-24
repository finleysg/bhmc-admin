"use client"

import { useRouter, usePathname } from "next/navigation"
import { useEffect } from "react"

import { useAuth } from "../../lib/auth-context"

const UNGUARDED_ROUTES = ["/sign-in", "/restricted"]
const isUnder = (pathname: string, routes: string[]) =>
	routes.some((route) => pathname === route || pathname.startsWith(`${route}/`))

/**
 * Where a signed-in user may not be, and where to send them instead (null: stay). Without Event
 * or Club Admin, `areas` are all a user may use, plus the dashboard to choose between several.
 */
function redirectFor(pathname: string, hasAdminAccess: boolean, areas: string[]) {
	if (hasAdminAccess || isUnder(pathname, areas)) return null
	if (areas.length === 0) return "/restricted"
	if (areas.length === 1) return areas[0]
	return pathname === "/" ? null : "/"
}

export function AdminRoleGuard({ children }: { children: React.ReactNode }) {
	const {
		isAuthenticated,
		hasAdminAccess,
		hasBoardAccess,
		hasPayoutsAccess,
		hasCheckInAccess,
		isLoading,
	} = useAuth()
	const router = useRouter()
	const pathname = usePathname()

	const areas = [
		...(hasBoardAccess ? ["/library"] : []),
		...(hasPayoutsAccess ? ["/payouts"] : []),
		...(hasCheckInAccess ? ["/check-in"] : []),
	]
	const isUnguarded = isUnder(pathname, UNGUARDED_ROUTES)
	// The payout alerts are for the Payouts role; the API refuses roles with no alerts.
	const isOwnAlerts = hasPayoutsAccess && isUnder(pathname, ["/email-alerts"])
	const target =
		!isLoading && !isUnguarded && !isOwnAlerts && isAuthenticated
			? redirectFor(pathname, hasAdminAccess, areas)
			: null

	useEffect(() => {
		if (target) router.replace(target)
	}, [target, router])

	if (target) return null

	return <>{children}</>
}
