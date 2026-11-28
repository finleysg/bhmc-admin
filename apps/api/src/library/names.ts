import { libraryExtension } from "@repo/domain/functions"

export const MAX_TAG_LENGTH = 60

/** Trims and collapses internal whitespace. */
export function normalizeName(name: string): string {
	return name.trim().replace(/\s+/g, " ")
}

/** Why a file or folder name is refused, or null when it is fine. */
export function invalidName(name: string, maxLength: number): string | null {
	if (!name) return "Enter a name"
	if (name.length > maxLength) return `Names can be at most ${maxLength} characters`
	if (/[/\\]/.test(name)) return "Names cannot contain / or \\"
	if (/[\u0000-\u001f]/.test(name)) return "Names cannot contain control characters"
	return null
}

/** Names are compared without regard to case, as the database collation does. */
export const nameKey = (name: string) => name.toLowerCase()

/**
 * "Minutes.pdf" becomes "Minutes (2).pdf", or (3) and on, whichever is free first. The stem is
 * shortened when needed so the result fits in `maxLength`.
 */
export function keepBothName(name: string, taken: Iterable<string>, maxLength: number): string {
	const takenKeys = new Set([...taken].map(nameKey))
	const ext = libraryExtension(name)
	const stem = ext ? name.slice(0, -(ext.length + 1)) : name
	const suffix = ext ? `.${name.slice(-ext.length)}` : ""
	for (let n = 2; ; n++) {
		const counter = ` (${n})`
		const room = maxLength - counter.length - suffix.length
		const candidate = `${stem.slice(0, room).trimEnd()}${counter}${suffix}`
		if (!takenKeys.has(nameKey(candidate))) return candidate
	}
}

/**
 * Tag names as stored: trimmed, internal spaces collapsed, blanks dropped, and
 * duplicates (ignoring case) dropped, keeping the first spelling.
 */
export function normalizeTagNames(names: string[]): string[] {
	const result = new Map<string, string>()
	for (const raw of names) {
		const name = normalizeName(raw)
		if (name && !result.has(nameKey(name))) result.set(nameKey(name), name)
	}
	return [...result.values()]
}
