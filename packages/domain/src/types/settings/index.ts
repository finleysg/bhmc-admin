interface SettingViewBase {
	key: string
	label: string
	description: string
	/** Null while the setting still uses its default. */
	updatedAt: string | null
	updatedBy: string | null
}

/** A whole number within limits, such as an alert lead time. */
export interface IntegerSettingView extends SettingViewBase {
	type: "integer"
	min: number
	max: number
	/** Shown after the value, e.g. "days". */
	unit?: string
	value: number
	defaultValue: number
}

/** A list of email addresses, such as an alert's recipients. */
export interface EmailListSettingView extends SettingViewBase {
	type: "emails"
	value: string[]
	defaultValue: string[]
}

/** An admin setting as shown on the Settings page. */
export type AdminSettingView = IntegerSettingView | EmailListSettingView
