/** Club records maintained on the admin site (admin modernization slice 9). */

/** A player named on a record. */
export interface RecordPlayer {
	id: number
	firstName: string
	lastName: string
}

/** A hole in one. */
export interface Ace {
	id: number
	season: number
	holeName: string
	player: RecordPlayer
	/** ISO date (YYYY-MM-DD), when known. */
	shotDate: string | null
}

export interface BoardMember {
	id: number
	player: RecordPlayer
	role: string
	/** The last season of the member's term. */
	termExpires: number
}

/** One season's Dam Cup result. */
export interface DamCupResult {
	id: number
	season: number
	goodGuys: number
	badGuys: number
	site: string
}
