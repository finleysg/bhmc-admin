import { LIBRARY_FILE_TYPES, type LibraryPreviewKind } from "../types"

/** The lower-case extension of a file name, without the dot ("" if none). */
export function libraryExtension(name: string): string {
	const dot = name.lastIndexOf(".")
	return dot > 0 ? name.slice(dot + 1).toLowerCase() : ""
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
