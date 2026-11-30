import {
	BadRequestException,
	ConflictException,
	Inject,
	Injectable,
	NotFoundException,
} from "@nestjs/common"
import type { Choice, DjangoUser, Page, Photo, Tag, TagUsage } from "@repo/domain/types"
import sharp from "sharp"
import { z } from "zod"

import { AuditService, cleared, type AuditContext } from "../audit"
import { fromMysqlDatetime, parseBody, toPage, type Paging } from "../common"
import { DrizzleService, toDbString, type PhotoRow } from "../database"
import { MediaStorageService } from "../media"
import { PublicSiteService } from "../public-site"

import { PhotosRepository, type PhotoFilter, type TagCounts } from "./photos.repository"

export interface PhotoFile {
	filename: string
	contentType: string
	data: Buffer
}

const MAX_TAG_LENGTH = 40
const tagName = z.string().trim().min(1).max(MAX_TAG_LENGTH)

/** Tags arrive as a list, or (from a multipart form) as names joined by "|". */
const tagList = z.preprocess(
	(v) =>
		typeof v === "string"
			? v
					.split("|")
					.map((t) => t.trim())
					.filter(Boolean)
			: v,
	z.array(tagName).transform((names) => [...new Set(names)]),
)

const photoFields = z.object({
	year: z.coerce.number().int().min(1900).max(2100),
	caption: z.string().trim().max(240).default(""),
	tags: tagList.default([]),
})

const photoUpdate = z.object({
	year: z.number().int().min(1900).max(2100).optional(),
	caption: z.string().trim().max(240).optional(),
	tags: tagList.optional(),
})

const tagFields = z.object({ name: tagName })

const PUBLIC_TAGS = ["photos"]

function audited(
	row: Pick<PhotoRow, "year" | "caption" | "rawImage" | "playerId">,
	tags: string[],
) {
	return {
		year: row.year,
		caption: row.caption,
		rawImage: row.rawImage,
		playerId: row.playerId,
		tags,
	}
}

const toTagUsage = (r: TagCounts): TagUsage => ({
	id: r.tag.id,
	name: r.tag.name,
	photos: r.photos,
	documents: r.documents,
	events: r.events,
})

function displayName(user: DjangoUser): string {
	return `${user.firstName} ${user.lastName}`.trim()
}

/**
 * Photos in the public media bucket, their tags, and members' profile pictures. Django builds
 * the mobile and web renditions on first read, so the photos here report the original image
 * for every size.
 */
@Injectable()
export class PhotosService {
	constructor(
		@Inject(DrizzleService) private readonly drizzle: DrizzleService,
		@Inject(PhotosRepository) private readonly repository: PhotosRepository,
		@Inject(MediaStorageService) private readonly storage: MediaStorageService,
		@Inject(AuditService) private readonly audit: AuditService,
		@Inject(PublicSiteService) private readonly publicSite: PublicSiteService,
	) {}

	async list(filter: PhotoFilter, paging: Paging): Promise<Page<Photo>> {
		const { rows, total } = await this.repository.list(filter, paging)
		const tags = await this.repository.tagsFor(rows.map((r) => r.id))
		return toPage(
			rows.map((row) => this.toPhoto(row, tags.get(row.id) ?? [])),
			total,
			paging,
		)
	}

	async get(id: number): Promise<Photo> {
		const row = await this.repository.find(id)
		if (!row) throw new NotFoundException(`Photo ${id} not found`)
		const tags = await this.repository.tagsFor([id])
		return this.toPhoto(row, tags.get(id) ?? [])
	}

	/** Uploads a club photo with its tags. */
	async create(
		body: unknown,
		file: PhotoFile | undefined,
		user: DjangoUser,
		context: AuditContext,
	): Promise<Photo> {
		const fields = parseBody(photoFields, body)
		const image = await requireImage(file)
		const key = await this.storage.put(
			"photos",
			fields.year,
			image.filename,
			image.data,
			image.contentType,
		)
		const id = await this.drizzle.db.transaction(async (tx) => {
			const values = {
				year: fields.year,
				caption: fields.caption || null,
				rawImage: key,
				playerId: null,
				createdBy: displayName(user),
				lastUpdate: toDbString(new Date()),
			}
			const id = await this.repository.insert(tx, values)
			await this.repository.setTags(tx, id, fields.tags)
			await this.audit.record(tx, context, {
				operation: "photo.create",
				entityType: "photo",
				entityId: id,
				before: {},
				after: audited(values, fields.tags),
			})
			return id
		})
		await this.publicSite.revalidate(PUBLIC_TAGS)
		return this.get(id)
	}

	/** Uploads the signed-in member's own profile picture. */
	async uploadProfilePicture(
		file: PhotoFile | undefined,
		user: DjangoUser,
		context: AuditContext,
	): Promise<Photo> {
		const image = await requireImage(file)
		// Profile pictures have always been stored under season 0.
		const key = await this.storage.put("photos", 0, image.filename, image.data, image.contentType)
		const id = await this.drizzle.db.transaction(async (tx) => {
			const previous = await this.repository.lockPlayerPicture(tx, user.playerId)
			if (previous === undefined) throw new NotFoundException("Your player record was not found")
			const values = {
				year: 0,
				caption: displayName(user),
				rawImage: key,
				playerId: user.playerId,
				createdBy: displayName(user),
				lastUpdate: toDbString(new Date()),
			}
			const id = await this.repository.insert(tx, values)
			await this.repository.setProfilePicture(tx, user.playerId, id)
			await this.audit.record(tx, context, {
				operation: "player.profile-picture",
				entityType: "player",
				entityId: user.playerId,
				before: { profilePictureId: previous },
				after: { profilePictureId: id },
			})
			return id
		})
		return this.get(id)
	}

	async update(id: number, body: unknown, context: AuditContext): Promise<Photo> {
		const fields = parseBody(photoUpdate, body)
		const changed = await this.drizzle.db.transaction(async (tx) => {
			const before = await this.repository.lock(tx, id)
			if (!before) throw new NotFoundException(`Photo ${id} not found`)
			const beforeTags = ((await this.repository.tagsFor([id], tx)).get(id) ?? []).map(
				(t) => t.name,
			)
			const after = {
				...before,
				...(fields.year !== undefined ? { year: fields.year } : {}),
				...(fields.caption !== undefined ? { caption: fields.caption || null } : {}),
			}
			const afterTags = fields.tags ?? beforeTags
			const wrote = await this.audit.record(tx, context, {
				operation: "photo.update",
				entityType: "photo",
				entityId: id,
				before: audited(before, beforeTags),
				after: audited(after, afterTags),
			})
			if (!wrote) return false
			await this.repository.update(tx, id, {
				year: after.year,
				caption: after.caption,
				lastUpdate: toDbString(new Date()),
			})
			if (fields.tags) await this.repository.setTags(tx, id, fields.tags)
			return true
		})
		if (changed) await this.publicSite.revalidate(PUBLIC_TAGS)
		return this.get(id)
	}

	/** Deletes a photo that is no player's profile picture. Its file stays stored. */
	async delete(id: number, context: AuditContext): Promise<void> {
		await this.drizzle.db.transaction(async (tx) => {
			const before = await this.repository.lock(tx, id)
			if (!before) throw new NotFoundException(`Photo ${id} not found`)
			if ((await this.repository.profilePictureOwners(tx, id)) > 0) {
				throw new ConflictException("This photo is a player's profile picture")
			}
			const tags = ((await this.repository.tagsFor([id], tx)).get(id) ?? []).map((t) => t.name)
			await this.repository.delete(tx, id)
			await this.audit.record(tx, context, {
				operation: "photo.delete",
				entityType: "photo",
				entityId: id,
				before: audited(before, tags),
				after: cleared(audited(before, tags)),
			})
		})
		await this.publicSite.revalidate(PUBLIC_TAGS)
	}

	// ── Tags ──

	async tags(filter: { q?: string }, paging: Paging): Promise<Page<TagUsage>> {
		const { rows, total } = await this.repository.tagCounts(filter, paging)
		return toPage(rows.map(toTagUsage), total, paging)
	}

	async tag(tagId: number): Promise<TagUsage> {
		const { rows } = await this.repository.tagCounts({ id: tagId })
		if (!rows[0]) throw new NotFoundException(`Tag ${tagId} not found`)
		return toTagUsage(rows[0])
	}

	/** Every tag, for pickers. */
	async tagChoices(): Promise<Choice[]> {
		return this.repository.tagChoices()
	}

	async createTag(body: unknown, context: AuditContext): Promise<Tag> {
		const { name } = parseBody(tagFields, body)
		return this.drizzle.db.transaction(async (tx) => {
			if (await this.repository.tagByName(tx, name)) {
				throw new ConflictException(`A tag named ${name} already exists`)
			}
			const id = await this.repository.insertTag(tx, name)
			await this.audit.record(tx, context, {
				operation: "tag.create",
				entityType: "tag",
				entityId: id,
				before: {},
				after: { name },
			})
			return { id, name }
		})
	}

	async renameTag(id: number, body: unknown, context: AuditContext): Promise<Tag> {
		const { name } = parseBody(tagFields, body)
		const result = await this.drizzle.db.transaction(async (tx) => {
			const before = await this.repository.lockTag(tx, id)
			if (!before) throw new NotFoundException(`Tag ${id} not found`)
			const existing = await this.repository.tagByName(tx, name)
			if (existing && existing.id !== id) {
				throw new ConflictException(`A tag named ${name} already exists`)
			}
			const wrote = await this.audit.record(tx, context, {
				operation: "tag.rename",
				entityType: "tag",
				entityId: id,
				before: { name: before.name },
				after: { name },
			})
			if (wrote) await this.repository.renameTag(tx, id, name)
			return { tag: { id, name }, wrote }
		})
		if (result.wrote) await this.publicSite.revalidate(PUBLIC_TAGS)
		return result.tag
	}

	/** Deletes a tag no photo, document, or event uses. */
	async deleteTag(id: number, context: AuditContext): Promise<void> {
		await this.drizzle.db.transaction(async (tx) => {
			const before = await this.repository.lockTag(tx, id)
			if (!before) throw new NotFoundException(`Tag ${id} not found`)
			const uses = await this.repository.tagUses(tx, id)
			if (uses > 0) {
				throw new ConflictException(
					`${before.name} is used ${uses} time${uses === 1 ? "" : "s"}; only unused tags can be deleted`,
				)
			}
			await this.repository.deleteTag(tx, id)
			await this.audit.record(tx, context, {
				operation: "tag.delete",
				entityType: "tag",
				entityId: id,
				before: { name: before.name },
				after: { name: null },
			})
		})
	}

	private toPhoto(row: PhotoRow, tags: { id: number; name: string }[]): Photo {
		const url = this.storage.url(row.rawImage)
		return {
			id: row.id,
			year: row.year,
			caption: row.caption,
			mobileUrl: url,
			webUrl: url,
			imageUrl: url,
			playerId: row.playerId,
			createdBy: row.createdBy,
			lastUpdate: fromMysqlDatetime(row.lastUpdate),
			tags: tags.map((t) => ({ id: t.id, tag: t.name })),
		}
	}
}

/**
 * Formats Django's Pillow can also decode when it builds the mobile and web renditions, by
 * the type sharp detects in the bytes (the upload's own Content-Type is not trusted).
 */
const IMAGE_TYPES: Record<string, string> = {
	jpeg: "image/jpeg",
	png: "image/png",
	gif: "image/gif",
	webp: "image/webp",
}

/**
 * Decodes the whole image, as Django's ImageField did, so a corrupt or mislabeled file is
 * refused here instead of breaking the gallery when Django renders it. Returns the file with
 * the content type of its real format.
 */
async function requireImage(file: PhotoFile | undefined): Promise<PhotoFile> {
	if (!file || file.data.length === 0) throw new BadRequestException("An image is required")
	const refused = new BadRequestException("The file must be a JPEG, PNG, GIF, or WebP image")
	try {
		const image = sharp(file.data, { failOn: "error" })
		const { format } = await image.metadata()
		const contentType = IMAGE_TYPES[format]
		if (!contentType) throw refused
		await image.stats()
		return { ...file, contentType }
	} catch (error) {
		if (error === refused) throw error
		throw new BadRequestException("The image could not be read; it may be damaged")
	}
}
