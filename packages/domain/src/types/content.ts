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
