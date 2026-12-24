import type { AlertType } from "@repo/domain/types"

/** One thing that needs attention, stated so the reader can act on it. */
export interface AlertFinding {
	/** Which alert this is; admins opt in to each. */
	alert: AlertType
	/** The source's name, used to group findings in the digest. */
	source: string
	/** What is wrong. */
	title: string
	/** Why it matters and how to fix it. */
	detail: string
	/** Where to fix it, as an absolute URL. */
	link?: string
}

/**
 * Produces the findings for one kind of alert (e.g. readiness). Sources are
 * registered under ALERT_SOURCES; the daily job asks each for today's findings.
 */
export interface AlertSource {
	name: string
	findings(today: Date): Promise<AlertFinding[]>
}

export const ALERT_SOURCES = Symbol("ALERT_SOURCES")

/** Everything one recipient will receive in today's email. */
export interface AlertDigest {
	email: string
	findings: Omit<AlertFinding, "alert">[]
}
