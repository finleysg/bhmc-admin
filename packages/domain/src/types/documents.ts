export const DOCUMENT_TYPES = {
	R: "Event Results",
	T: "Event Tee Times",
	L: "Event Flights",
	P: "Season Long Points",
	D: "Dam Cup",
	M: "Match Play",
	F: "Financial Statements",
	S: "Sign Up",
	O: "Other",
	Z: "Data",
} as const

export type DocumentTypeCode = keyof typeof DOCUMENT_TYPES

export interface Document {
	id: number
	year: number
	title: string
	documentType: DocumentTypeCode
	file: string
	event: number | null
	eventType: string | null
	createdBy: string
	lastUpdate: string
}

export interface ClubDocumentCode {
	id: number
	code: string
	displayName: string
	location: string
}

/** A club document code with the document filling it, if any (the club documents list). */
export interface ClubDocumentSlot extends ClubDocumentCode {
	/** The static document record linking the code to its document. */
	staticDocumentId: number | null
	document: Document | null
}

export interface StaticDocument {
	id: number
	code: string
	document: Document
}

export interface Tag {
	id: number
	name: string
}

/** A tag with how many photos, documents, and events (photo tag) use it. */
export interface TagUsage extends Tag {
	photos: number
	documents: number
	events: number
}

export interface PhotoTag {
	id: number
	tag: string
}

export interface Photo {
	id: number
	year: number
	caption: string | null
	mobileUrl: string
	webUrl: string
	imageUrl: string
	playerId: number | null
	createdBy: string
	lastUpdate: string
	tags: PhotoTag[]
}
