export const money = (amount: number) => `$${amount.toFixed(2)}`

/** "North 8:10 AM", the course alone, or a dash when there is neither. */
export const startLabel = (courseName: string | null, start: string | null) =>
	[courseName, start].filter(Boolean).join(" ") || "—"
