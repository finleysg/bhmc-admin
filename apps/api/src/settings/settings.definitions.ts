/**
 * Every admin setting: its type, limits, and default. Adding a setting is a code
 * change here; no migration is needed (values live in core_adminsetting).
 */
interface IntegerSetting {
	label: string
	description: string
	type: "integer"
	min: number
	max: number
	unit?: string
	default: number
}

interface EmailListSetting {
	label: string
	description: string
	type: "emails"
	default: readonly string[]
}

type SettingDefinition = IntegerSetting | EmailListSetting

/** At most this many addresses in an email list. */
const MAX_EMAILS = 20
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export const SETTING_DEFINITIONS = {
	"readiness.alertLeadDays": {
		label: "Readiness alert lead time",
		description:
			"How many days before an event's signup opens to start emailing Event Admins about readiness findings.",
		type: "integer",
		min: 1,
		max: 60,
		unit: "days",
		default: 7,
	},
	"readiness.playAlertLeadDays": {
		label: "Ready to Play alert lead time",
		description:
			"How many days before an event is played to start emailing Event Admins about blocking Ready to Play findings (roster not synced, tee sheet not imported or posted).",
		type: "integer",
		min: 0,
		max: 14,
		unit: "days",
		default: 1,
	},
	"closeout.unclosedAlertDays": {
		label: "Results not closed alert",
		description:
			"How many days after results are imported to start emailing about an event that hasn't been closed. Closing it confirms its payouts.",
		type: "integer",
		min: 1,
		max: 30,
		unit: "days",
		default: 3,
	},
	"closeout.unclosedAlertRecipients": {
		label: "Results not closed alert recipients",
		description:
			"Email addresses, one per line, that get the results not closed alert. When empty, it goes to Event Admins.",
		type: "emails",
		default: [],
	},
	"payouts.creditAlertDays": {
		label: "Credit not posted reminder",
		description:
			"How many days after an event is closed to start emailing about pro shop credit that hasn't been marked posted.",
		type: "integer",
		min: 1,
		max: 60,
		unit: "days",
		default: 3,
	},
	"payouts.creditAlertRecipients": {
		label: "Credit not posted reminder recipients",
		description:
			"Email addresses, one per line, that get the credit reminder (the pro shop liaison). They need the Payouts role to mark it posted. When empty, it goes to Event Admins.",
		type: "emails",
		default: [],
	},
	"payouts.cashAlertDays": {
		label: "Cash not delivered reminder",
		description:
			"How many days after an event is closed to start emailing about skins cash that hasn't been marked delivered.",
		type: "integer",
		min: 1,
		max: 60,
		unit: "days",
		default: 7,
	},
	"payouts.cashAlertRecipients": {
		label: "Cash not delivered reminder recipients",
		description:
			"Email addresses, one per line, that get the cash reminder (the treasurer). They need the Payouts role to mark it delivered. When empty, it goes to Event Admins.",
		type: "emails",
		default: [],
	},
} as const satisfies Record<string, SettingDefinition>

export type SettingKey = keyof typeof SETTING_DEFINITIONS

/** The value a setting holds: a number, or a list of email addresses. */
export type SettingValue<K extends SettingKey> = (typeof SETTING_DEFINITIONS)[K] extends {
	type: "emails"
}
	? string[]
	: number

export function isSettingKey(key: string): key is SettingKey {
	return Object.hasOwn(SETTING_DEFINITIONS, key)
}

/** An error message if `value` is not valid for the setting, otherwise null. */
export function validateSetting(key: SettingKey, value: unknown): string | null {
	const def: SettingDefinition = SETTING_DEFINITIONS[key]
	if (def.type === "emails") {
		if (!Array.isArray(value) || !value.every((v) => typeof v === "string")) {
			return `${def.label} must be a list of email addresses`
		}
		const invalid = value.find((v) => !EMAIL.test(v))
		if (invalid !== undefined) return `"${invalid}" is not an email address`
		if (value.length > MAX_EMAILS) return `${def.label} can have at most ${MAX_EMAILS} addresses`
		if (new Set(value.map((v) => v.toLowerCase())).size !== value.length) {
			return `${def.label} lists an address twice`
		}
		return null
	}
	if (typeof value !== "number" || !Number.isInteger(value)) {
		return `${def.label} must be a whole number`
	}
	if (value < def.min || value > def.max) {
		return `${def.label} must be between ${def.min} and ${def.max}`
	}
	return null
}
