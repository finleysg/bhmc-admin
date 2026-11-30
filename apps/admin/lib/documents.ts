import type { Document } from "@repo/domain/types"

/** A document's file name, from its URL. */
export function documentFileName(doc: Document): string {
	return doc.file.split("/").pop() || doc.title
}
