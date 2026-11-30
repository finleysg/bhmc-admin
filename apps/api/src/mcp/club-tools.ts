import { z } from "zod"

import { DOCUMENT_TYPES, type DocumentTypeCode } from "@repo/domain/types"

import type { ContentService } from "../content"
import type { DocumentsService } from "../documents"
import type { PhotosService } from "../photos"

import {
	apply,
	APPLY_NOTE,
	id,
	listInput,
	pagingOf,
	READ,
	tool,
	ToolError,
	WRITE,
	type McpTool,
} from "./mcp-tool"

const documentType = z
	.enum(Object.keys(DOCUMENT_TYPES) as [DocumentTypeCode, ...DocumentTypeCode[]])
	.describe(
		`Document type: ${Object.entries(DOCUMENT_TYPES)
			.map(([code, label]) => `${code} ${label}`)
			.join(", ")}`,
	)

export interface ClubToolServices {
	content: ContentService
	documents: DocumentsService
	photos: PhotosService
}

/**
 * Club content (admin modernization slice 9): documents, club documents, photos, tags, page
 * content, and contact messages.
 * Uploading files is left to the admin site and the CLI. The services clear the public
 * site's cache themselves.
 */
export function clubTools({ content, documents, photos }: ClubToolServices): McpTool[] {
	return [
		tool({
			name: "list_documents",
			title: "Documents",
			description:
				"Documents (results, tee times, flights, club documents...), newest first, matching a title, optionally for one event, season, or type. Each has a public file URL. Returns one page.",
			roles: ["event-admin", "club-admin"],
			annotations: READ,
			inputSchema: z.object({
				...listInput,
				eventId: id.optional(),
				year: z.number().int().optional().describe("Season"),
				type: documentType.optional(),
			}),
			run: ({ search, eventId, year, type, ...paging }) =>
				documents.list({ q: search, eventId, year, documentType: type }, pagingOf(paging)),
		}),

		tool({
			name: "update_document",
			title: "Change a document's details",
			description:
				"Changes a document's title, type, season, or event (null for none). Its file stays; replace files in the admin site." +
				APPLY_NOTE,
			roles: ["event-admin", "club-admin"],
			annotations: WRITE,
			inputSchema: z.object({
				documentId: id,
				title: z.string().optional(),
				documentType: documentType.optional(),
				year: z.number().int().optional(),
				eventId: id.nullable().optional(),
				apply,
			}),
			run: async ({ documentId, apply, ...changes }, ctx) => {
				const input = Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined))
				if (Object.keys(input).length === 0) throw new ToolError("Give at least one change")
				if (!apply) {
					const doc = await documents.get(documentId)
					const before = {
						title: doc.title,
						documentType: doc.documentType,
						year: doc.year,
						eventId: doc.event,
					}
					return { dryRun: true, documentId, before, after: { ...before, ...input } }
				}
				return documents.update(documentId, input, undefined, ctx.audit)
			},
		}),

		tool({
			name: "list_club_documents",
			title: "Club documents",
			description:
				"The fixed club document codes (spots on the public site), matching a name or code, each with the document filling it, if any. Returns one page.",
			roles: ["club-admin"],
			annotations: READ,
			inputSchema: z.object(listInput),
			run: ({ search, ...paging }) => documents.slots({ q: search }, pagingOf(paging)),
		}),

		tool({
			name: "set_club_document",
			title: "Set a club document",
			description:
				"Points a club document code at an existing document (from list_documents), filling it or replacing its current document." +
				APPLY_NOTE,
			roles: ["club-admin"],
			annotations: WRITE,
			inputSchema: z.object({ code: z.string(), documentId: id, apply }),
			run: async ({ code, documentId, apply }, ctx) => {
				const slot = await documents.slot(code).catch(() => null)
				if (!slot) {
					const codes = (await documents.codes()).map((c) => c.code)
					throw new ToolError(`No club document code ${code}. Codes: ${codes.join(", ")}`)
				}
				if (!apply) {
					const doc = await documents.get(documentId)
					return {
						dryRun: true,
						code,
						before: slot.document
							? { documentId: slot.document.id, title: slot.document.title }
							: null,
						after: { documentId: doc.id, title: doc.title },
					}
				}
				return slot.staticDocumentId !== null
					? documents.updateStatic(slot.staticDocumentId, { documentId }, ctx.audit)
					: documents.createStatic({ code, documentId }, ctx.audit)
			},
		}),

		tool({
			name: "update_club_document_code",
			title: "Rename a club document code",
			description:
				"Changes a club document code's display name or location. The code itself is fixed." +
				APPLY_NOTE,
			roles: ["club-admin"],
			annotations: WRITE,
			inputSchema: z.object({
				code: z.string(),
				displayName: z.string().optional(),
				location: z.string().optional(),
				apply,
			}),
			run: async ({ code, apply, ...changes }, ctx) => {
				const input = Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined))
				if (Object.keys(input).length === 0) throw new ToolError("Give at least one change")
				if (!apply) {
					const slot = await documents.slot(code)
					const before = { displayName: slot.displayName, location: slot.location }
					return { dryRun: true, code, before, after: { ...before, ...input } }
				}
				return documents.updateCode(code, input, ctx.audit)
			},
		}),

		tool({
			name: "list_photos",
			title: "Photos",
			description:
				"Club photos, newest first, matching a caption, optionally for one season or tag. Returns one page.",
			roles: ["club-admin"],
			annotations: READ,
			inputSchema: z.object({
				...listInput,
				year: z.number().int().optional(),
				tag: z.string().optional(),
			}),
			run: ({ search, year, tag, ...paging }) =>
				photos.list({ q: search, year, tag }, pagingOf(paging)),
		}),

		tool({
			name: "update_photo",
			title: "Change a photo",
			description:
				"Changes a photo's caption or season, or replaces its tags (tags that don't exist are created)." +
				APPLY_NOTE,
			roles: ["club-admin"],
			annotations: WRITE,
			inputSchema: z.object({
				photoId: id,
				caption: z.string().optional(),
				year: z.number().int().optional(),
				tags: z.array(z.string()).optional(),
				apply,
			}),
			run: async ({ photoId, apply, ...changes }, ctx) => {
				const input = Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined))
				if (Object.keys(input).length === 0) throw new ToolError("Give at least one change")
				if (!apply) {
					const photo = await photos.get(photoId)
					const before = {
						caption: photo.caption,
						year: photo.year,
						tags: photo.tags.map((t) => t.tag),
					}
					return { dryRun: true, photoId, before, after: { ...before, ...input } }
				}
				return photos.update(photoId, input, ctx.audit)
			},
		}),

		tool({
			name: "list_tags",
			title: "Photo tags",
			description:
				"Photo tags matching a name, with how many photos, documents, and events use each. Returns one page.",
			roles: ["club-admin"],
			annotations: READ,
			inputSchema: z.object(listInput),
			run: ({ search, ...paging }) => photos.tags({ q: search }, pagingOf(paging)),
		}),

		tool({
			name: "rename_tag",
			title: "Rename a photo tag",
			description: "Renames a photo tag. Refused if another tag has the name." + APPLY_NOTE,
			roles: ["club-admin"],
			annotations: WRITE,
			inputSchema: z.object({ tagId: id, name: z.string(), apply }),
			run: async ({ tagId, name, apply }, ctx) => {
				if (!apply) {
					const tag = await photos.tag(tagId)
					return { dryRun: true, tagId, before: { name: tag.name }, after: { name } }
				}
				return photos.renameTag(tagId, { name }, ctx.audit)
			},
		}),

		tool({
			name: "delete_tag",
			title: "Delete a photo tag",
			description: "Deletes a photo tag that no photo, document, or event uses." + APPLY_NOTE,
			roles: ["club-admin"],
			annotations: WRITE,
			inputSchema: z.object({ tagId: id, apply }),
			run: async ({ tagId, apply }, ctx) => {
				if (!apply) {
					const tag = await photos.tag(tagId)
					const uses = tag.photos + tag.documents + tag.events
					return { dryRun: true, wouldDelete: tag, refused: uses > 0 ? "The tag is in use" : null }
				}
				await photos.deleteTag(tagId, ctx.audit)
				return { deleted: tagId }
			},
		}),

		tool({
			name: "list_page_content",
			title: "Page content",
			description:
				"The titled markdown blocks on public pages (membership, contact, about...), by key, matching a key, title, or text, with their markdown. Returns one page.",
			roles: ["club-admin"],
			annotations: READ,
			inputSchema: z.object(listInput),
			run: ({ search, ...paging }) => content.pageContents({ q: search }, pagingOf(paging)),
		}),

		tool({
			name: "update_page_content",
			title: "Change page content",
			description:
				"Changes a page content's title (null for no heading) or markdown text. Keys are fixed: page content can't be added or removed. The dry run shows the whole text before and after." +
				APPLY_NOTE,
			roles: ["club-admin"],
			annotations: WRITE,
			inputSchema: z.object({
				pageContentId: id,
				title: z.string().nullable().optional(),
				content: z.string().optional().describe("Markdown"),
				apply,
			}),
			run: async ({ pageContentId, apply, ...changes }, ctx) => {
				const input = Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined))
				if (Object.keys(input).length === 0) throw new ToolError("Give at least one change")
				if (!apply) {
					const current = await content.pageContent(pageContentId)
					const before = { title: current.title, content: current.content }
					return {
						dryRun: true,
						pageContentId,
						key: current.key,
						before,
						after: { ...before, ...input },
					}
				}
				return content.updatePageContent(pageContentId, input, ctx.audit)
			},
		}),

		tool({
			name: "list_contact_messages",
			title: "Contact messages",
			description:
				"Messages sent from the public contact page, newest first, matching a name, email, or text. Returns one page.",
			roles: ["club-admin"],
			annotations: READ,
			inputSchema: z.object(listInput),
			run: ({ search, ...paging }) => content.contactMessages({ q: search }, pagingOf(paging)),
		}),
	]
}
