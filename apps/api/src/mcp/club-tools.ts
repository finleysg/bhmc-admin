import { z } from "zod"

import { DOCUMENT_TYPES, type DocumentTypeCode } from "@repo/domain/types"

import type { DocumentsService } from "../documents"
import type { PhotosService } from "../photos"

import { apply, APPLY_NOTE, id, READ, tool, ToolError, WRITE, type McpTool } from "./mcp-tool"

const documentType = z
	.enum(Object.keys(DOCUMENT_TYPES) as [DocumentTypeCode, ...DocumentTypeCode[]])
	.describe(
		`Document type: ${Object.entries(DOCUMENT_TYPES)
			.map(([code, label]) => `${code} ${label}`)
			.join(", ")}`,
	)

export interface ClubToolServices {
	documents: DocumentsService
	photos: PhotosService
}

/**
 * Club content (admin modernization slice 9): documents, club documents, photos, and tags.
 * Uploading files is left to the admin site and the CLI. The services clear the public
 * site's cache themselves.
 */
export function clubTools({ documents, photos }: ClubToolServices): McpTool[] {
	return [
		tool({
			name: "list_documents",
			title: "Documents",
			description:
				"Documents (results, tee times, flights, club documents...), newest first, optionally for one event, season, or type. Each has a public file URL.",
			roles: ["event-admin", "club-admin"],
			annotations: READ,
			inputSchema: z.object({
				eventId: id.optional(),
				year: z.number().int().optional().describe("Season"),
				type: documentType.optional(),
			}),
			run: ({ eventId, year, type }) => documents.list({ eventId, year, documentType: type }),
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
				"The fixed club document codes (spots on the public site) and the document filling each, if any.",
			roles: ["club-admin"],
			annotations: READ,
			run: async () => {
				const [codes, filled] = await Promise.all([documents.codes(), documents.staticDocuments()])
				return codes.map((c) => ({
					...c,
					staticDocument: filled.find((s) => s.code === c.code) ?? null,
				}))
			},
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
				const codes = await documents.codes()
				if (!codes.some((c) => c.code === code)) {
					throw new ToolError(
						`No club document code ${code}. Codes: ${codes.map((c) => c.code).join(", ")}`,
					)
				}
				const current = (await documents.staticDocuments()).find((s) => s.code === code)
				if (!apply) {
					const doc = await documents.get(documentId)
					return {
						dryRun: true,
						code,
						before: current
							? { documentId: current.document.id, title: current.document.title }
							: null,
						after: { documentId: doc.id, title: doc.title },
					}
				}
				return current
					? documents.updateStatic(current.id, { documentId }, ctx.audit)
					: documents.createStatic({ code, documentId }, ctx.audit)
			},
		}),

		tool({
			name: "list_photos",
			title: "Photos",
			description: "Club photos, newest first, optionally for one season or tag (at most 200).",
			roles: ["club-admin"],
			annotations: READ,
			inputSchema: z.object({
				year: z.number().int().optional(),
				tag: z.string().optional(),
				limit: z.number().int().min(1).max(200).default(50),
			}),
			run: ({ year, tag, limit }) => photos.list({ year, tag, limit }),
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
			description: "Photo tags, with how many photos, documents, and events use each.",
			roles: ["event-admin", "club-admin"],
			annotations: READ,
			run: () => photos.tags(),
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
					const tag = (await photos.tags()).find((t) => t.id === tagId)
					if (!tag) throw new ToolError(`No tag ${tagId}`)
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
					const tag = (await photos.tags()).find((t) => t.id === tagId)
					if (!tag) throw new ToolError(`No tag ${tagId}`)
					const uses = tag.photos + tag.documents + tag.events
					return { dryRun: true, wouldDelete: tag, refused: uses > 0 ? "The tag is in use" : null }
				}
				await photos.deleteTag(tagId, ctx.audit)
				return { deleted: tagId }
			},
		}),
	]
}
