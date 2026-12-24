"use client"

import { Bell } from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"

import { hasAdminRole } from "@repo/domain/functions"
import { ALERT_ROLES } from "@repo/domain/types"

import { Button } from "@/components/shadcn/button"

import { useAuth } from "../../lib/auth-context"

import ThemeToggle from "./theme-toggle"
import UserMenu from "./user-menu"

function getTitle(pathname: string): string {
	const segments = pathname.split("/").filter(Boolean)
	if (segments.length === 0) return "BHMC Administration"
	if (segments[0] === "club") {
		if (segments.length >= 2 && segments[1] === "players") return "Player Management"
		return "Club Administration"
	}
	if (segments[0] === "events") {
		if (segments.length === 1) return "Event Administration"
		if (segments.length >= 3) {
			const subpage = segments[2]
			if (subpage === "closeout") return "Results and Closeout"
			if (subpage === "reports") {
				if (segments.length >= 4 && segments[3] === "payments") return "Payment Report"
				return "Event Reports"
			}
			if (subpage === "players") return "Player Management"
			if (subpage === "direct-payments") return "Direct Payments"
			if (subpage === "copy") return "Copy Event"
		}
		return "Event Administration"
	}
	if (segments[0] === "payouts") return "Payouts"
	if (segments[0] === "check-in") return "Check-in"
	if (segments[0] === "library") return "Document Library"
	if (segments[0] === "email-alerts") return "Email Alerts"
	return "BHMC Administration"
}

export default function Header() {
	const pathname = usePathname()
	const title = getTitle(pathname)
	const { user } = useAuth()

	return (
		<header className="sticky top-0 z-40 border-b bg-header text-header-foreground">
			<div className="container mx-auto flex min-h-14 items-center gap-4 px-4">
				<h1 className="flex-1 font-heading text-xl font-bold">{title}</h1>
				{user && hasAdminRole(user, ALERT_ROLES) && (
					<Button
						variant="ghost"
						size="icon"
						asChild
						className="text-header-foreground hover:bg-white/10 hover:text-header-foreground"
					>
						<Link href="/email-alerts" aria-label="Email alerts">
							<Bell className="size-5" />
						</Link>
					</Button>
				)}
				<UserMenu />
				<ThemeToggle />
			</div>
		</header>
	)
}
