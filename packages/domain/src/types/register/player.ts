export interface Player {
	id: number
	firstName: string
	lastName: string
	email: string
	phoneNumber?: string | null
	ghin?: string | null
	tee: string
	birthDate?: string | null
	isMember: boolean
	lastSeason?: number | null
	ggId?: string | null
	userId?: number | null
	stripeCustomerId?: string | null
}

/** The error code when season sign-up stops because the member has no valid birth date. */
export const BIRTH_DATE_REQUIRED = "birth_date_required"

/** The error code when season sign-up stops because the member is too young. */
export const MINIMUM_AGE_REQUIRED = "minimum_age_required"

export interface PlayerUpdate {
	firstName?: string
	lastName?: string
	email?: string
	phoneNumber?: string | null
	ghin?: string | null
	tee?: string
	birthDate?: string | null
	isMember?: boolean
}
