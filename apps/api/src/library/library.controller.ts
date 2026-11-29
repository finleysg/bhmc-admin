import {
	Body,
	Controller,
	createParamDecorator,
	Delete,
	ExecutionContext,
	Get,
	HttpCode,
	Inject,
	NotFoundException,
	Param,
	ParseIntPipe,
	Patch,
	Post,
	Put,
	Query,
	UploadedFile,
	UseInterceptors,
} from "@nestjs/common"
import { FileInterceptor } from "@nestjs/platform-express"
import {
	LIBRARY_MAX_FILE_BYTES,
	type LibraryBulkResult,
	type LibraryFileDetail,
	type LibraryFileItem,
	type LibraryFileText,
	type LibraryFolderContents,
	type LibraryFolderNode,
	type LibraryMember,
	type LibrarySearchResult,
	type LibraryTagRef,
	type LibraryTagView,
	type LibraryTrashItem,
	type LibraryTree,
} from "@repo/domain/types"

import { ADMIN_CLIENT_HEADER } from "../audit"
import { Roles, type AuthenticatedRequest } from "../auth"

import { LibraryService, type LibraryActor, type UploadInput } from "./library.service"

/** The signed-in user and their audit context. */
const Actor = createParamDecorator((_: unknown, ctx: ExecutionContext): LibraryActor => {
	const req = ctx.switchToHttp().getRequest<AuthenticatedRequest>()
	return {
		user: req.user,
		audit: {
			actorId: req.user.id,
			client: req.headers[ADMIN_CLIENT_HEADER] === "cli" ? "cli" : "ui",
		},
	}
})

/** "root" for the library root, otherwise a folder id. */
function folderParam(id: string): number | null {
	if (id === "root") return null
	const n = Number(id)
	if (!Number.isInteger(n) || n <= 0) throw new NotFoundException("Folder not found")
	return n
}

/** The fields of multer's file that the library reads. */
interface UploadedLibraryFile {
	originalname: string
	buffer: Buffer
}

/** One file per request, held in memory (50 MB at most), checked by the service. */
const uploadInterceptor = () =>
	FileInterceptor("file", { limits: { fileSize: LIBRARY_MAX_FILE_BYTES, files: 1 } })

function uploadInput(file: UploadedLibraryFile | undefined): UploadInput {
	if (!file) return { filename: "", data: Buffer.alloc(0) }
	// Multer decodes the multipart filename as latin1; browsers send UTF-8.
	return { filename: Buffer.from(file.originalname, "latin1").toString("utf8"), data: file.buffer }
}

/**
 * The Document Library (ADR 0007). Every endpoint requires the Board role; the service
 * checks document-admin rights and visibility (hidden items answer 404).
 */
@Controller("library")
@Roles("board")
export class LibraryController {
	constructor(@Inject(LibraryService) private readonly service: LibraryService) {}

	@Get("folders")
	folders(@Actor() actor: LibraryActor): Promise<LibraryTree> {
		return this.service.folders(actor.user)
	}

	@Get("folders/:id")
	contents(@Actor() actor: LibraryActor, @Param("id") id: string): Promise<LibraryFolderContents> {
		return this.service.contents(actor.user, folderParam(id))
	}

	@Post("folders")
	createFolder(
		@Actor() actor: LibraryActor,
		@Body() body: { name?: unknown; parentId?: unknown },
	): Promise<LibraryFolderNode> {
		return this.service.createFolder(actor, body ?? {})
	}

	@Patch("folders/:id")
	updateFolder(
		@Actor() actor: LibraryActor,
		@Param("id", ParseIntPipe) id: number,
		@Body() body: { name?: unknown; parentId?: unknown },
	): Promise<LibraryFolderNode> {
		return this.service.updateFolder(actor, id, body ?? {})
	}

	@Delete("folders/:id")
	@HttpCode(204)
	deleteFolder(@Actor() actor: LibraryActor, @Param("id", ParseIntPipe) id: number): Promise<void> {
		return this.service.deleteFolder(actor, id)
	}

	@Put("folders/:id/access")
	setAccess(
		@Actor() actor: LibraryActor,
		@Param("id", ParseIntPipe) id: number,
		@Body() body: { restricted?: unknown; userIds?: unknown },
	): Promise<LibraryFolderNode> {
		return this.service.setAccess(actor, id, body ?? {})
	}

	@Post("folders/:id/files")
	@UseInterceptors(uploadInterceptor())
	upload(
		@Actor() actor: LibraryActor,
		@Param("id") id: string,
		@UploadedFile() file: UploadedLibraryFile | undefined,
		@Body() body: { onConflict?: string },
	): Promise<LibraryFileItem> {
		const onConflict =
			body?.onConflict === "version" || body?.onConflict === "keep-both"
				? body.onConflict
				: undefined
		return this.service.upload(actor, folderParam(id), uploadInput(file), { onConflict })
	}

	@Get("files/:id")
	file(
		@Actor() actor: LibraryActor,
		@Param("id", ParseIntPipe) id: number,
	): Promise<LibraryFileDetail> {
		return this.service.file(actor.user, id)
	}

	@Get("files/:id/text")
	fileText(
		@Actor() actor: LibraryActor,
		@Param("id", ParseIntPipe) id: number,
		@Query("offset") offset?: string,
	): Promise<LibraryFileText> {
		return this.service.fileText(actor.user, id, offset === undefined ? 0 : Number(offset))
	}

	@Post("files/:id/versions")
	@UseInterceptors(uploadInterceptor())
	addVersion(
		@Actor() actor: LibraryActor,
		@Param("id", ParseIntPipe) id: number,
		@UploadedFile() file: UploadedLibraryFile | undefined,
	): Promise<LibraryFileItem> {
		return this.service.addVersion(actor, id, uploadInput(file))
	}

	@Post("files/bulk-move")
	@HttpCode(200)
	moveFiles(
		@Actor() actor: LibraryActor,
		@Body() body: { fileIds?: unknown; folderId?: unknown; dryRun?: unknown },
	): Promise<LibraryBulkResult> {
		return this.service.moveFiles(actor, body ?? {})
	}

	@Post("files/bulk-delete")
	@HttpCode(200)
	deleteFiles(
		@Actor() actor: LibraryActor,
		@Body() body: { fileIds?: unknown; dryRun?: unknown },
	): Promise<LibraryBulkResult> {
		return this.service.deleteFiles(actor, body ?? {})
	}

	@Post("files/bulk-tags")
	@HttpCode(200)
	updateFilesTags(
		@Actor() actor: LibraryActor,
		@Body() body: { fileIds?: unknown; add?: unknown; remove?: unknown; dryRun?: unknown },
	): Promise<LibraryBulkResult> {
		return this.service.updateFilesTags(actor, body ?? {})
	}

	@Patch("files/:id")
	updateFile(
		@Actor() actor: LibraryActor,
		@Param("id", ParseIntPipe) id: number,
		@Body() body: { name?: unknown; folderId?: unknown },
	): Promise<LibraryFileItem> {
		return this.service.updateFile(actor, id, body ?? {})
	}

	@Delete("files/:id")
	@HttpCode(204)
	deleteFile(@Actor() actor: LibraryActor, @Param("id", ParseIntPipe) id: number): Promise<void> {
		return this.service.deleteFile(actor, id)
	}

	@Post("files/:id/restore-version/:version")
	restoreVersion(
		@Actor() actor: LibraryActor,
		@Param("id", ParseIntPipe) id: number,
		@Param("version", ParseIntPipe) version: number,
	): Promise<LibraryFileItem> {
		return this.service.restoreVersion(actor, id, version)
	}

	@Put("files/:id/tags")
	setTags(
		@Actor() actor: LibraryActor,
		@Param("id", ParseIntPipe) id: number,
		@Body() body: { names?: unknown },
	): Promise<LibraryTagRef[]> {
		return this.service.setFileTags(actor, id, body ?? {})
	}

	@Get("files/:id/versions/:version/url")
	versionUrl(
		@Actor() actor: LibraryActor,
		@Param("id", ParseIntPipe) id: number,
		@Param("version", ParseIntPipe) version: number,
		@Query("disposition") disposition?: string,
	): Promise<{ url: string }> {
		return this.service.versionUrl(
			actor.user,
			id,
			version,
			disposition === "inline" ? "inline" : "attachment",
		)
	}

	@Get("search")
	search(
		@Actor() actor: LibraryActor,
		@Query("q") q?: string,
		@Query("tag") tag?: string,
	): Promise<LibrarySearchResult[]> {
		return this.service.search(actor.user, q, tag)
	}

	@Get("tags")
	tags(@Actor() actor: LibraryActor): Promise<LibraryTagView[]> {
		return this.service.tags(actor.user)
	}

	@Patch("tags/:id")
	renameTag(
		@Actor() actor: LibraryActor,
		@Param("id", ParseIntPipe) id: number,
		@Body() body: { name?: unknown },
	): Promise<LibraryTagRef> {
		return this.service.renameTag(actor, id, body ?? {})
	}

	@Post("tags/:id/merge")
	@HttpCode(204)
	mergeTag(
		@Actor() actor: LibraryActor,
		@Param("id", ParseIntPipe) id: number,
		@Body() body: { intoId?: unknown },
	): Promise<void> {
		return this.service.mergeTag(actor, id, body ?? {})
	}

	@Delete("tags/:id")
	@HttpCode(204)
	deleteTag(@Actor() actor: LibraryActor, @Param("id", ParseIntPipe) id: number): Promise<void> {
		return this.service.deleteTag(actor, id)
	}

	@Get("trash")
	trash(@Actor() actor: LibraryActor): Promise<LibraryTrashItem[]> {
		return this.service.trash(actor.user)
	}

	@Post("trash/:type/:id/restore")
	@HttpCode(204)
	restore(
		@Actor() actor: LibraryActor,
		@Param("type") type: string,
		@Param("id", ParseIntPipe) id: number,
		@Body() body: { folderId?: unknown },
	): Promise<void> {
		return this.service.restore(actor, type, id, body ?? {})
	}

	@Get("members")
	members(@Actor() actor: LibraryActor): Promise<LibraryMember[]> {
		return this.service.members(actor.user)
	}
}
