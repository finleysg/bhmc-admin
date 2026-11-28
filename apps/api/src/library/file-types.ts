import { libraryExtension } from "@repo/domain/functions"
import { LIBRARY_FILE_TYPES } from "@repo/domain/types"

export interface CheckedFileType {
	/** Lower-case extension without the dot. */
	ext: string
	/** The content type the file is stored and served as (from the allowlist, not the browser). */
	contentType: string
}

const startsWith = (data: Buffer, bytes: number[], offset = 0) =>
	data.length >= offset + bytes.length && bytes.every((b, i) => data[offset + i] === b)

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0))

const ZIP = [0x50, 0x4b, 0x03, 0x04]
const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]

/** An Office Open XML file is a zip whose entries live under this folder. */
const isOoxml = (data: Buffer, folder: string) =>
	startsWith(data, ZIP) && data.includes(`${folder}/`, 0, "latin1")

/** Plain text: no NUL bytes near the start (UTF-8 or a legacy single-byte encoding). */
const isText = (data: Buffer) => !data.subarray(0, 8192).includes(0)

/** Checks each allowed extension against the file's leading bytes. */
const SIGNATURES: Record<string, (data: Buffer) => boolean> = {
	// The PDF header may follow up to 1 KB of junk.
	pdf: (d) => d.subarray(0, 1024).includes("%PDF-", 0, "latin1"),
	docx: (d) => isOoxml(d, "word"),
	xlsx: (d) => isOoxml(d, "xl"),
	pptx: (d) => isOoxml(d, "ppt"),
	doc: (d) => startsWith(d, OLE),
	xls: (d) => startsWith(d, OLE),
	ppt: (d) => startsWith(d, OLE),
	jpg: (d) => startsWith(d, [0xff, 0xd8, 0xff]),
	jpeg: (d) => startsWith(d, [0xff, 0xd8, 0xff]),
	png: (d) => startsWith(d, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
	gif: (d) => startsWith(d, ascii("GIF87a")) || startsWith(d, ascii("GIF89a")),
	webp: (d) => startsWith(d, ascii("RIFF")) && startsWith(d, ascii("WEBP"), 8),
	txt: isText,
	csv: isText,
	md: isText,
}

/**
 * Checks a file against the allowlist by its name's extension, then checks its contents
 * (magic bytes) match that type. Returns null with a reason when the file is refused.
 */
export function checkFileType(
	name: string,
	data: Buffer,
): { ok: true; type: CheckedFileType } | { ok: false; reason: string } {
	const ext = libraryExtension(name)
	const contentType = LIBRARY_FILE_TYPES[ext]
	const matches = SIGNATURES[ext]
	if (!contentType || !matches) {
		return { ok: false, reason: `${name}: .${ext || "(none)"} files are not allowed` }
	}
	if (data.length === 0) return { ok: false, reason: `${name} is empty` }
	if (!matches(data)) {
		return { ok: false, reason: `${name}: the contents are not a valid .${ext} file` }
	}
	return { ok: true, type: { ext, contentType } }
}
