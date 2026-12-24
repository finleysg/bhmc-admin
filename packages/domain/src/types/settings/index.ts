/** An admin setting as shown on the Settings page: a whole number within limits. */
export interface AdminSettingView {
	key: string
	label: string
	description: string
	/** Null while the setting still uses its default. */
	updatedAt: string | null
	updatedBy: string | null
	type: "integer"
	min: number
	max: number
	/** Shown after the value, e.g. "days". */
	unit?: string
	value: number
	defaultValue: number
}
