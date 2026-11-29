import {
	Body,
	Controller,
	Delete,
	Get,
	HttpCode,
	Inject,
	Param,
	ParseIntPipe,
	Patch,
	Post,
	Query,
	Req,
	UploadedFile,
	UseInterceptors,
} from "@nestjs/common"
import { FileInterceptor } from "@nestjs/platform-express"
import type { Photo, Tag, TagUsage } from "@repo/domain/types"

import { Audit, type AuditContext } from "../audit"
import { ClubAdmin, Roles, type AuthenticatedRequest } from "../auth"

import { PhotosService, type PhotoFile } from "./photos.service"

/** The most a photo upload may be. */
export const PHOTO_MAX_FILE_BYTES = 20 * 1024 * 1024

interface UploadedPhotoFile {
	originalname: string
	mimetype: string
	buffer: Buffer
}

/** Uploads arrive as `raw_image`, the field Django used, so existing forms keep working. */
const uploadInterceptor = () =>
	FileInterceptor("raw_image", { limits: { fileSize: PHOTO_MAX_FILE_BYTES, files: 1 } })

function photoFile(file: UploadedPhotoFile | undefined): PhotoFile | undefined {
	if (!file) return undefined
	return {
		filename: Buffer.from(file.originalname, "latin1").toString("utf8"),
		contentType: file.mimetype,
		data: file.buffer,
	}
}

function positiveInt(value: string | undefined): number | undefined {
	if (value === undefined || value === "") return undefined
	const n = Number(value)
	return Number.isInteger(n) && n > 0 ? n : undefined
}

@Controller("photos")
export class PhotosController {
	constructor(@Inject(PhotosService) private readonly service: PhotosService) {}

	/** Any signed-in member: replaces their own profile picture. */
	@Post("profile")
	@Roles()
	@UseInterceptors(uploadInterceptor())
	uploadProfilePicture(
		@Req() req: AuthenticatedRequest,
		@UploadedFile() file: UploadedPhotoFile | undefined,
		@Audit() audit: AuditContext,
	): Promise<Photo> {
		return this.service.uploadProfilePicture(photoFile(file), req.user, audit)
	}

	@Get()
	@ClubAdmin()
	list(
		@Query("year") year?: string,
		@Query("tag") tag?: string,
		@Query("limit") limit?: string,
	): Promise<Photo[]> {
		return this.service.list({
			year: positiveInt(year),
			tag: tag?.trim() || undefined,
			limit: Math.min(positiveInt(limit) ?? 50, 200),
		})
	}

	@Get(":id")
	@ClubAdmin()
	get(@Param("id", ParseIntPipe) id: number): Promise<Photo> {
		return this.service.get(id)
	}

	@Post()
	@ClubAdmin()
	@UseInterceptors(uploadInterceptor())
	create(
		@Req() req: AuthenticatedRequest,
		@UploadedFile() file: UploadedPhotoFile | undefined,
		@Body() body: unknown,
		@Audit() audit: AuditContext,
	): Promise<Photo> {
		return this.service.create(body ?? {}, photoFile(file), req.user, audit)
	}

	@Patch(":id")
	@ClubAdmin()
	update(
		@Param("id", ParseIntPipe) id: number,
		@Body() body: unknown,
		@Audit() audit: AuditContext,
	): Promise<Photo> {
		return this.service.update(id, body ?? {}, audit)
	}

	@Delete(":id")
	@ClubAdmin()
	@HttpCode(204)
	delete(@Param("id", ParseIntPipe) id: number, @Audit() audit: AuditContext): Promise<void> {
		return this.service.delete(id, audit)
	}
}

/** Photo tags. Event Admins read them for an event's photo tag; Club Admins maintain them. */
@Controller("tags")
export class TagsController {
	constructor(@Inject(PhotosService) private readonly service: PhotosService) {}

	@Get()
	@Roles("event-admin", "club-admin")
	list(): Promise<TagUsage[]> {
		return this.service.tags()
	}

	@Post()
	@ClubAdmin()
	create(@Body() body: unknown, @Audit() audit: AuditContext): Promise<Tag> {
		return this.service.createTag(body ?? {}, audit)
	}

	@Patch(":id")
	@ClubAdmin()
	rename(
		@Param("id", ParseIntPipe) id: number,
		@Body() body: unknown,
		@Audit() audit: AuditContext,
	): Promise<Tag> {
		return this.service.renameTag(id, body ?? {}, audit)
	}

	@Delete(":id")
	@ClubAdmin()
	@HttpCode(204)
	delete(@Param("id", ParseIntPipe) id: number, @Audit() audit: AuditContext): Promise<void> {
		return this.service.deleteTag(id, audit)
	}
}
