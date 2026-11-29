import { createHash } from "node:crypto"
import { readdir, readFile, stat } from "node:fs/promises"
import * as path from "node:path"

import { Inject, Injectable } from "@nestjs/common"
import { LIBRARY_MAX_DEPTH, LIBRARY_MAX_FILE_BYTES, type DjangoUser } from "@repo/domain/types"

import { checkFileType } from "./file-types"
import { LibraryRepository } from "./library.repository"
import { isDocumentAdmin, LibraryService, type LibraryActor } from "./library.service"
import { nameKey, normalizeName } from "./names"

export interface ImportOptions {
	/** Local directory to import (an `aws s3 sync` copy or an unzipped Box export). */
	source: string
	/** Library folder path to import into, e.g. "Archive/Box". Missing folders are created. */
	into: string
	/** Email of the document admin the import is recorded as. */
	actor: string
	/** Report what would happen and change nothing. */
	dryRun?: boolean
	log?: (line: string) => void
}

export interface ImportReport {
	/** Library paths of folders created (or that would be). */
	folders: string[]
	/** Library paths of files imported (or that would be). */
	files: string[]
	/** Source paths skipped, with why. */
	skipped: { path: string; reason: string }[]
}

/** macOS and zip-export clutter, skipped without a report. */
const IGNORED = (name: string) =>
	name.startsWith(".") || name === "__MACOSX" || name === "Thumbs.db"

/**
 * Imports a local directory tree into the library through LibraryService, so imports get the
 * same type checks, " (2)" name rule, audit (as `library.file.import`), and text extraction as
 * uploads. Re-running skips files already imported with the same name and contents.
 */
@Injectable()
export class LibraryImporter {
	constructor(
		@Inject(LibraryService) private readonly service: LibraryService,
		@Inject(LibraryRepository) private readonly repository: LibraryRepository,
	) {}

	async run(options: ImportOptions): Promise<ImportReport> {
		const log = options.log ?? (() => undefined)
		const actor = await this.actor(options.actor)
		const report: ImportReport = { folders: [], files: [], skipped: [] }
		const intoNames = options.into
			.split("/")
			.map(normalizeName)
			.filter((n) => n)
		if (intoNames.length === 0) throw new Error("--into must name a library folder")
		if (intoNames.length > LIBRARY_MAX_DEPTH) {
			throw new Error(`--into is deeper than ${LIBRARY_MAX_DEPTH} levels`)
		}

		/** Finds or creates a folder by name. Undefined means it would be created (dry run). */
		const folderFor = async (
			parentId: number | null | undefined,
			name: string,
			libraryPath: string,
		): Promise<number | undefined> => {
			if (parentId !== undefined) {
				const { folders } = await this.service.folders(actor.user)
				const existing = folders.find(
					(f) => f.parentId === parentId && nameKey(f.name) === nameKey(name),
				)
				if (existing) return existing.id
			}
			report.folders.push(libraryPath)
			log(`${options.dryRun ? "would create" : "create"} folder ${libraryPath}`)
			if (options.dryRun) return undefined
			return (await this.service.createFolder(actor, { name, parentId: parentId ?? null })).id
		}

		let intoId: number | undefined
		for (const [i, name] of intoNames.entries()) {
			const parentId = i === 0 ? null : intoId
			intoId = await folderFor(parentId, name, intoNames.slice(0, i + 1).join(" / "))
		}

		const walk = async (
			dir: string,
			folderId: number | undefined,
			libraryPath: string[],
		): Promise<void> => {
			const entries = (await readdir(dir, { withFileTypes: true }))
				.filter((e) => !IGNORED(e.name))
				.sort((a, b) => a.name.localeCompare(b.name))
			for (const entry of entries) {
				const source = path.join(dir, entry.name)
				const skip = (reason: string) => {
					report.skipped.push({ path: source, reason })
					log(`skip ${source}: ${reason}`)
				}
				if (entry.isDirectory()) {
					if (libraryPath.length >= LIBRARY_MAX_DEPTH) {
						skip(`deeper than ${LIBRARY_MAX_DEPTH} folder levels`)
						continue
					}
					const name = normalizeName(entry.name)
					const childPath = [...libraryPath, name]
					await walk(source, await folderFor(folderId, name, childPath.join(" / ")), childPath)
				} else if (entry.isFile()) {
					await this.importFile(
						actor,
						source,
						entry.name,
						folderId,
						libraryPath,
						options,
						report,
						skip,
					)
				}
			}
		}
		await walk(options.source, intoId, intoNames)
		return report
	}

	private async importFile(
		actor: LibraryActor,
		source: string,
		filename: string,
		folderId: number | undefined,
		libraryPath: string[],
		options: ImportOptions,
		report: ImportReport,
		skip: (reason: string) => void,
	): Promise<void> {
		const info = await stat(source)
		if (info.size > LIBRARY_MAX_FILE_BYTES) return skip("larger than 50 MB")
		const data = await readFile(source)
		const checked = checkFileType(filename, data)
		if (!checked.ok) return skip(checked.reason)
		const sha256 = createHash("sha256").update(data).digest("hex")
		if (folderId !== undefined && (await this.repository.hasImported(folderId, filename, sha256))) {
			return skip("already imported")
		}
		const target = [...libraryPath, filename].join(" / ")
		report.files.push(target)
		options.log?.(`${options.dryRun ? "would import" : "import"} ${target}`)
		if (options.dryRun) return
		await this.service.upload(
			actor,
			folderId ?? null,
			{ filename, data },
			{
				onConflict: "keep-both",
				uploadedAt: info.mtime,
				operation: "library.file.import",
				waitForText: true,
			},
		)
	}

	private async actor(email: string): Promise<LibraryActor> {
		const row = await this.repository.findUserByEmail(email)
		if (!row) throw new Error(`No active user with email ${email}`)
		const user: DjangoUser = {
			id: row.userId,
			email: row.email,
			firstName: row.firstName,
			lastName: row.lastName,
			isActive: true,
			isStaff: row.isStaff,
			isSuperuser: row.isSuperuser,
			ghin: null,
			birthDate: null,
			playerId: 0,
			groups: row.groups,
		}
		if (!isDocumentAdmin(user)) {
			throw new Error(`${email} must be a document admin (Board and Document Admin)`)
		}
		return { user, audit: { actorId: user.id, client: "cli" } }
	}
}
