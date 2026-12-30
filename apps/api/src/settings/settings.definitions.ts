/**
 * Every admin setting: its type, limits, and default. Adding a setting is a code
 * change here; no migration is needed (values live in core_adminsetting).
 */
interface IntegerSettingDefinition {
	label: string
	description: string
	type: "integer"
	min: number
	max: number
	unit?: string
	default: number
}

interface BooleanSettingDefinition {
	label: string
	description: string
	type: "boolean"
	default: boolean
}

type SettingDefinition = IntegerSettingDefinition | BooleanSettingDefinition

export const SETTING_DEFINITIONS = {
	"readiness.alertLeadDays": {
		label: "Readiness alert lead time",
		description:
			"How many days before an event's signup opens to start emailing about readiness findings.",
		type: "integer",
		min: 1,
		max: 60,
		unit: "days",
		default: 7,
	},
	"readiness.playAlertLeadDays": {
		label: "Ready to Play alert lead time",
		description:
			"How many days before an event is played to start emailing about blocking Ready to Play findings (roster not synced, tee sheet not imported or posted).",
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
	require_birth_date: {
		label: "Require birth date",
		description:
			"Members must have a valid birth date on their player record to sign up for the season. Anyone without one is asked for it before they can continue. Applies only to season registration on the website, not to players an admin adds.",
		type: "boolean",
		default: false,
	},
	minimum_season_age: {
		label: "Minimum age for the season",
		description:
			"The age a member must reach by April 1 of the season's year to register for the season. Applies only while Require birth date is on. To make an exception, an admin can add the player to the event.",
		type: "integer",
		// Birth dates that make someone younger than 10 are already refused as typos.
		min: 10,
		max: 100,
		unit: "years",
		default: 18,
	},
} as const satisfies Record<string, SettingDefinition>

export type SettingKey = keyof typeof SETTING_DEFINITIONS

export type SettingValue<K extends SettingKey> =
	(typeof SETTING_DEFINITIONS)[K]["type"] extends "boolean" ? boolean : number

export function isSettingKey(key: string): key is SettingKey {
	return Object.hasOwn(SETTING_DEFINITIONS, key)
}

/** An error message if `value` is not valid for the setting, otherwise null. */
export function validateSetting(key: SettingKey, value: unknown): string | null {
	const def: SettingDefinition = SETTING_DEFINITIONS[key]
	if (def.type === "boolean") {
		return typeof value === "boolean" ? null : `${def.label} must be on or off`
	}
	if (typeof value !== "number" || !Number.isInteger(value)) {
		return `${def.label} must be a whole number`
	}
	if (value < def.min || value > def.max) {
		return `${def.label} must be between ${def.min} and ${def.max}`
	}
	return null
}
