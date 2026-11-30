/** A titled markdown block on a public page, found by its fixed key. */
export interface PageContent {
	id: number
	key: string
	title: string | null
	/** Markdown. */
	content: string
}

/** A message sent from the public contact form. */
export interface ContactMessage {
	id: number
	fullName: string
	email: string
	messageText: string
	/** ISO 8601, UTC. */
	messageDate: string
}

/** Who sees an announcement on the public home page. */
export const ANNOUNCEMENT_VISIBILITY = {
	A: "Everyone",
	M: "Members only",
	N: "Non-members only",
} as const

export type AnnouncementVisibility = keyof typeof ANNOUNCEMENT_VISIBILITY

/** Where an announcement is in its display window, as the list filters it. */
export const ANNOUNCEMENT_STATUSES = {
	current: "Showing now",
	upcoming: "Upcoming",
	expired: "Expired",
} as const

export type AnnouncementStatus = keyof typeof ANNOUNCEMENT_STATUSES

/** A document attached to an announcement. */
export interface AnnouncementDocument {
	id: number
	title: string
	documentType: string
	year: number | null
}

/** A news item on the public home page, shown between its start and expiry. */
export interface Announcement {
	id: number
	title: string
	/** Markdown. */
	text: string
	visibility: AnnouncementVisibility
	/** ISO 8601, UTC. */
	starts: string
	/** ISO 8601, UTC. */
	expires: string
	event: { id: number; name: string; startDate: string } | null
	documents: AnnouncementDocument[]
}
