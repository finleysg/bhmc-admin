"use client"

import { hasAdminRole } from "@repo/domain/functions"

import { useAuth } from "../lib/auth-context"
import LinkCard from "./components/link-card"
import { PageLayout } from "./components/ui/page-layout"
import { PageHeader } from "./components/ui/page-header"

export default function Home() {
	const { user, hasBoardAccess, hasPayoutsAccess, hasCheckInAccess } = useAuth()
	const signedIn = user !== null

	return (
		<PageLayout maxWidth="5xl">
			<PageHeader centered={false} className="text-primary mb-2">
				BHMC Admin
			</PageHeader>
			<p className="text-sm text-muted-foreground mb-6">
				Administrative actions for tournament management
			</p>

			<div className="grid gap-6 grid-cols-1 sm:grid-cols-2 lg:grid-cols-2">
				{!signedIn && (
					<LinkCard
						title="Sign In"
						description="Authenticate to enable admin actions."
						href="/sign-in"
						disabled={false}
						icon={"🔐"}
					/>
				)}

				{/* One card per role the user holds (superusers hold them all). */}
				{user && hasAdminRole(user, ["club-admin"]) && (
					<LinkCard
						title="Club Administration"
						description="Manage club-wide settings and members."
						href="/club"
						disabled={false}
						icon={"⛳"}
					/>
				)}

				{user && hasAdminRole(user, ["event-admin"]) && (
					<LinkCard
						title="Event Administration"
						description="Manage tournaments and events."
						href="/events"
						disabled={false}
						icon={"📅"}
					/>
				)}

				{hasCheckInAccess && (
					<LinkCard
						title="Check-in"
						description="See who owes a fee at the tee, and record cash."
						href="/check-in"
						disabled={false}
						icon={"🚩"}
					/>
				)}

				{hasPayoutsAccess && (
					<LinkCard
						title="Payouts"
						description="Mark pro shop credit posted and skins cash delivered."
						href="/payouts"
						disabled={false}
						icon={"💰"}
					/>
				)}

				{hasBoardAccess && (
					<LinkCard
						title="Document Library"
						description="Board documents, minutes, budgets, and contracts."
						href="/library"
						disabled={false}
						icon={"📁"}
					/>
				)}
			</div>
		</PageLayout>
	)
}
