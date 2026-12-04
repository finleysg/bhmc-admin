import { LIBRARY_FILE_TYPES, type DocumentTypeCode, type LibraryPreviewKind } from "../types"

/** The lower-case extension of a file name, without the dot ("" if none). */
export function libraryExtension(name: string): string {
	const dot = name.lastIndexOf(".")
	return dot > 0 ? name.slice(dot + 1).toLowerCase() : ""
}

/** A file, folder, or tag name as the library stores it: trimmed, internal whitespace collapsed. */
export function normalizeLibraryName(name: string): string {
	return name.trim().replace(/\s+/g, " ")
}

/** True if two names are the same library name: compared normalized and without regard to case, as the database collation does. */
export function sameLibraryName(a: string, b: string): boolean {
	return normalizeLibraryName(a).toLowerCase() === normalizeLibraryName(b).toLowerCase()
}

/** True if the library accepts files with this name's extension. */
export function isLibraryFileType(name: string): boolean {
	return Object.hasOwn(LIBRARY_FILE_TYPES, libraryExtension(name))
}

/** PDFs and the allowed images open in the browser; every other type downloads. */
export function libraryPreviewKind(contentType: string): LibraryPreviewKind {
	if (contentType === "application/pdf") return "pdf"
	if (["image/jpeg", "image/png", "image/gif", "image/webp"].includes(contentType)) return "image"
	return null
}

/**
 * What a Golf Genius report is, from its file name: "2026-12-10 Teesheet.pdf" is the tee sheet,
 * "2026-12-10 East Flights.pdf" a flights report. The public title drops the date and extension.
 * Used to file and publish event documents in the library.
 */
export function eventDocumentKind(filename: string): {
	documentType: DocumentTypeCode
	title: string
} {
	const stem = filename.replace(/\.[^.]+$/, "").trim()
	const title = stem.replace(/^(\d{4}-)?\d{1,2}-\d{1,2}[\s_-]+/, "").trim() || stem
	const documentType: DocumentTypeCode = /tee\s*-?\s*(sheet|times)/i.test(stem)
		? "T"
		: /flight/i.test(stem)
			? "L"
			: /result/i.test(stem)
				? "R"
				: "O"
	return { documentType, title: title.slice(0, 120) }
}
