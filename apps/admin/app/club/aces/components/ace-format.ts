/** "Jun 17, 2026" for an ISO date, or a dash when there is none. */
export function formatShotDate(date: string | null): string {
	if (!date) return "—"
	return new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { dateStyle: "medium" })
}

/** Seasons to filter by: this year back to 2000. */
export function seasonOptions(): { value: string; label: string }[] {
	const thisYear = new Date().getFullYear()
	return Array.from({ length: thisYear - 1999 }, (_, i) => {
		const year = String(thisYear - i)
		return { value: year, label: year }
	})
}
