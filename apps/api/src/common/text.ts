/**
 * The stored text when the new text differs from it only in line endings. Browsers submit form
 * text with CRLF line breaks, so saving unchanged markdown from the admin would otherwise
 * rewrite LF text (and record a change that isn't one).
 */
export function keepLineEndings<T extends string | null>(stored: T, submitted: T): T {
	const lf = (s: string) => s.replace(/\r\n?/g, "\n")
	return stored !== null && submitted !== null && lf(stored) === lf(submitted) ? stored : submitted
}
