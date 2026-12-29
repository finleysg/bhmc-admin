interface AdminSettingBase {
	key: string
	label: string
	description: string
	/** Null while the setting still uses its default. */
	updatedAt: string | null
	updatedBy: string | null
}

/** A whole number within limits. */
export interface IntegerSettingView extends AdminSettingBase {
	type: "integer"
	min: number
	max: number
	/** Shown after the value, e.g. "days". */
	unit?: string
	value: number
	defaultValue: number
}

/** On or off. */
export interface BooleanSettingView extends AdminSettingBase {
	type: "boolean"
	value: boolean
	defaultValue: boolean
}

/** An admin setting as shown on the Settings page. */
export type AdminSettingView = IntegerSettingView | BooleanSettingView
