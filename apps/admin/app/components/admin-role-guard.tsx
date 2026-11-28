"use client"

import { useRouter, usePathname } from "next/navigation"
import { useEffect } from "react"

import { useAuth } from "../../lib/auth-context"

const UNGUARDED_ROUTES = ["/sign-in", "/restricted"]
/** The only area a Board member without Event or Club Admin may use. */
const LIBRARY_ROUTES = ["/library", "/api/library"]

const isUnder = (pathname: string, routes: string[]) =>
	routes.some((route) => pathname === route || pathname.startsWith(`${route}/`))

/** Where a signed-in user may not be, and where to send them instead (null: stay). */
function redirectFor(pathname: string, hasAdminAccess: boolean, hasBoardAccess: boolean) {
	if (hasAdminAccess) return null
	if (hasBoardAccess) return isUnder(pathname, LIBRARY_ROUTES) ? null : "/library"
	return "/restricted"
}

export function AdminRoleGuard({ children }: { children: React.ReactNode }) {
	const { isAuthenticated, hasAdminAccess, hasBoardAccess, isLoading } = useAuth()
	const router = useRouter()
	const pathname = usePathname()

	const isUnguarded = isUnder(pathname, UNGUARDED_ROUTES)
	const target =
		!isLoading && !isUnguarded && isAuthenticated
			? redirectFor(pathname, hasAdminAccess, hasBoardAccess)
			: null

	useEffect(() => {
		if (target) router.replace(target)
	}, [target, router])

	if (target) return null

	return <>{children}</>
}
