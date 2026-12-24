import type { AdminRole } from "../auth"

/** Each alert an admin can opt in to; they arrive in one daily email. */
export type AlertType =
	| "registration-readiness"
	| "play-readiness"
	| "results-not-closed"
	| "credit-not-posted"
	| "cash-not-delivered"

/** The role each alert is for. Superusers can opt in to them all. */
export const ALERT_ROLE: Record<AlertType, AdminRole> = {
	"registration-readiness": "event-admin",
	"play-readiness": "event-admin",
	"results-not-closed": "event-admin",
	"credit-not-posted": "payouts",
	"cash-not-delivered": "payouts",
}

/** The roles that have any alerts to choose from. */
export const ALERT_ROLES: AdminRole[] = [...new Set(Object.values(ALERT_ROLE))]

/** One alert as shown on an admin's Email Alerts page. */
export interface AlertSubscriptionView {
	alert: AlertType
	label: string
	description: string
	/** Whether this admin has opted in to it. */
	subscribed: boolean
}
