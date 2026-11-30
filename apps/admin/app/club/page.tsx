"use client"

import LinkCard from "@/components/link-card"
import { useAuth } from "@/lib/auth-context"
import { LoadingSpinner } from "@/components/ui/loading-spinner"
import { PageLayout } from "@/components/ui/page-layout"

export default function ClubPage() {
	const { isAuthenticated: signedIn, isLoading: isPending } = useAuth()

	if (isPending) {
		return <LoadingSpinner size="lg" />
	}

	if (!signedIn) {
		return null // Middleware will redirect
	}

	return (
		<PageLayout maxWidth="5xl">
			<div className="grid gap-6 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
				<LinkCard
					title="Membership Report"
					description="View and export membership data"
					href="/club/membership"
					disabled={false}
					icon="📋"
				/>

				<LinkCard
					title="Manage Club Documents"
					description="Upload and organize club documents"
					href="/club/documents"
					disabled={false}
					icon="📁"
				/>

				<LinkCard
					title="Upload Photos"
					description="Add photos to the club gallery"
					href="/club/photos"
					disabled={false}
					icon="📷"
				/>

				<LinkCard
					title="Announcements"
					description="Create and manage club announcements"
					href="/club/announcements"
					disabled={false}
					icon="📢"
				/>

				<LinkCard
					title="Player Management"
					description="Search and manage player accounts"
					href="/club/players"
					disabled={false}
					icon="👤"
				/>

				<LinkCard
					title="Aces"
					description="Record holes in one"
					href="/club/aces"
					disabled={false}
					icon="⛳"
				/>

				<LinkCard
					title="Board Members"
					description="Maintain the board shown on the contact page"
					href="/club/board"
					disabled={false}
					icon="🏛️"
				/>

				<LinkCard
					title="Dam Cup"
					description="Record each season's Dam Cup result"
					href="/club/dam-cup"
					disabled={false}
					icon="🏆"
				/>

				<LinkCard
					title="Policies"
					description="Edit policies, local rules, and FAQs"
					href="/club/policies"
					disabled={false}
					icon="📜"
				/>

				<LinkCard
					title="Page Content"
					description="Edit the text blocks on public pages"
					href="/club/page-content"
					disabled={false}
					icon="📝"
				/>

				<LinkCard
					title="Contact Messages"
					description="Read messages sent from the contact page"
					href="/club/contact-messages"
					disabled={false}
					icon="✉️"
				/>

				<LinkCard
					title="Settings"
					description="Configure club settings"
					href="/club/settings"
					disabled={false}
					icon="⚙️"
				/>
			</div>
		</PageLayout>
	)
}
