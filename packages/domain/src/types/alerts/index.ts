import type { AdminRole } from "../auth"

/** Each alert an admin can opt in to; they arrive in one daily email. */
export type AlertType =
	| "registration-readiness"
	| "play-readiness"
	| "results-not-closed"
	| "credit-not-posted"
	| "cash-not-delivered"

/** Holding any of these (superusers hold them all) lets an admin choose their alerts. */
export const ALERT_ROLES: AdminRole[] = ["event-admin", "club-admin", "board", "payouts", "starter"]

/** One alert as shown on an admin's Email Alerts page. */
export interface AlertSubscriptionView {
	alert: AlertType
	label: string
	description: string
	/** Whether this admin has opted in to it. */
	subscribed: boolean
}
