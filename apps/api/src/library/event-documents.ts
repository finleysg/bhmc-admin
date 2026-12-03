import type { DocumentTypeCode } from "@repo/domain/types"

/**
 * What a Golf Genius report is, from its file name: "2026-12-10 Teesheet.pdf" is the tee sheet,
 * "2026-12-10 East Flights.pdf" a flights report. The public title drops the date and extension.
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

/** The event's library folder, under Events / <season>: "12-10 Individual LG-LN". */
export function eventFolderName(startDate: string, name: string): string {
	const monthDay = startDate.slice(5, 10)
	// Folder names can't contain slashes ("LG/LN").
	return `${monthDay} ${name.replace(/[\\/]/g, "-")}`.slice(0, 200)
}
