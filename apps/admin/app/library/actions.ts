"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { z } from "zod"

import {
	LIBRARY_RESTRICTABLE_ROLES,
	type AdminRole,
	type LibraryBulkResult,
} from "@repo/domain/types"

import type { FormState } from "@/lib/form-state"
import { apiRequest } from "@/lib/server-api"

const folderName = z.string().trim().min(1, "Enter a name").max(200, "Use at most 200 characters")
const fileName = z.string().trim().min(1, "Enter a name").max(255, "Use at most 255 characters")
const tagName = z.string().trim().min(1, "Enter a name").max(60, "Use at most 60 characters")

/** A folder choice from a select: "root" (or blank) is the library root. */
const folderChoice = z
	.string()
	.transform((v) => (v === "" || v === "root" ? null : Number(v)))
	.pipe(z.number({ error: "Choose a folder" }).int().positive().nullable())

const fail = (message?: string): FormState => ({ status: "error", message })

function done(message: string): FormState {
	revalidatePath("/library", "layout")
	return { status: "success", message }
}

const libraryHref = (folderId: number | null) =>
	folderId === null ? "/library" : `/library?folder=${folderId}`

export async function createFolder(
	parentId: number | null,
	_prev: FormState,
	formData: FormData,
): Promise<FormState> {
	const name = folderName.safeParse(formData.get("name") ?? "")
	if (!name.success) return fail(name.error.issues[0]?.message)
	const result = await apiRequest("/library/folders", "POST", { name: name.data, parentId })
	if (!result.ok) return fail(result.message)
	return done("Folder created")
}

export async function renameFolder(
	folderId: number,
	_prev: FormState,
	formData: FormData,
): Promise<FormState> {
	const name = folderName.safeParse(formData.get("name") ?? "")
	if (!name.success) return fail(name.error.issues[0]?.message)
	const result = await apiRequest(`/library/folders/${folderId}`, "PATCH", { name: name.data })
	if (!result.ok) return fail(result.message)
	return done("Folder renamed")
}

export async function moveFolder(
	folderId: number,
	_prev: FormState,
	formData: FormData,
): Promise<FormState> {
	const parentId = folderChoice.safeParse(formData.get("folderId") ?? "")
	if (!parentId.success) return fail(parentId.error.issues[0]?.message)
	const result = await apiRequest(`/library/folders/${folderId}`, "PATCH", {
		parentId: parentId.data,
	})
	if (!result.ok) return fail(result.message)
	return done("Folder moved")
}

/** Sends the folder and everything in it to Trash, then opens its parent. */
export async function deleteFolder(folderId: number, parentId: number | null): Promise<FormState> {
	const result = await apiRequest(`/library/folders/${folderId}`, "DELETE")
	if (!result.ok) return fail(result.message)
	revalidatePath("/library", "layout")
	redirect(libraryHref(parentId))
}

const accessSchema = z.object({
	restricted: z.boolean(),
	roles: z.array(z.enum(LIBRARY_RESTRICTABLE_ROLES as [AdminRole, ...AdminRole[]])),
})

export async function setFolderAccess(
	folderId: number,
	_prev: FormState,
	formData: FormData,
): Promise<FormState> {
	const parsed = accessSchema.safeParse({
		restricted: formData.get("restricted") === "on",
		roles: formData.getAll("roles"),
	})
	if (!parsed.success) return fail("Choose roles from the list")
	const { restricted, roles } = parsed.data
	const result = await apiRequest(`/library/folders/${folderId}/access`, "PUT", {
		restricted,
		roles: restricted ? roles : [],
	})
	if (!result.ok) return fail(result.message)
	return done(restricted ? "Access restricted" : "Folder open to the whole board")
}

export async function renameFile(
	fileId: number,
	_prev: FormState,
	formData: FormData,
): Promise<FormState> {
	const name = fileName.safeParse(formData.get("name") ?? "")
	if (!name.success) return fail(name.error.issues[0]?.message)
	const result = await apiRequest(`/library/files/${fileId}`, "PATCH", { name: name.data })
	if (!result.ok) return fail(result.message)
	return done("File renamed")
}

export async function moveFile(
	fileId: number,
	_prev: FormState,
	formData: FormData,
): Promise<FormState> {
	const folderId = folderChoice.safeParse(formData.get("folderId") ?? "")
	if (!folderId.success) return fail(folderId.error.issues[0]?.message)
	const result = await apiRequest(`/library/files/${fileId}`, "PATCH", { folderId: folderId.data })
	if (!result.ok) return fail(result.message)
	return done("File moved")
}

/** Sends the file to Trash, then opens its folder. */
export async function deleteFile(fileId: number, folderId: number | null): Promise<FormState> {
	const result = await apiRequest(`/library/files/${fileId}`, "DELETE")
	if (!result.ok) return fail(result.message)
	revalidatePath("/library", "layout")
	redirect(libraryHref(folderId))
}

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`

/** Moves the selected files into the folder chosen in the form. */
export async function moveFiles(
	fileIds: number[],
	_prev: FormState,
	formData: FormData,
): Promise<FormState> {
	const folderId = folderChoice.safeParse(formData.get("folderId") ?? "")
	if (!folderId.success) return fail(folderId.error.issues[0]?.message)
	const result = await apiRequest<LibraryBulkResult>("/library/files/bulk-move", "POST", {
		fileIds,
		folderId: folderId.data,
	})
	if (!result.ok) return fail(result.message)
	return done(`${plural(result.data.count, "file")} moved`)
}

/** Sends the selected files to Trash. */
export async function deleteFiles(fileIds: number[]): Promise<FormState> {
	const result = await apiRequest<LibraryBulkResult>("/library/files/bulk-delete", "POST", {
		fileIds,
	})
	if (!result.ok) return fail(result.message)
	return done(`${plural(result.data.count, "file")} moved to Trash`)
}

/** Adds the form's `add` tags to the selected files and removes its `remove` tags. */
export async function tagFiles(
	fileIds: number[],
	_prev: FormState,
	formData: FormData,
): Promise<FormState> {
	const add = z.array(tagName).safeParse(formData.getAll("add"))
	if (!add.success) return fail(add.error.issues[0]?.message)
	const remove = z.array(tagName).safeParse(formData.getAll("remove"))
	if (!remove.success) return fail(remove.error.issues[0]?.message)
	if (add.data.length === 0 && remove.data.length === 0) return fail("Choose tags to add or remove")
	const result = await apiRequest<LibraryBulkResult>("/library/files/bulk-tags", "POST", {
		fileIds,
		add: add.data,
		remove: remove.data,
	})
	if (!result.ok) return fail(result.message)
	return done(`Tags updated on ${plural(result.data.count, "file")}`)
}

export async function restoreVersion(fileId: number, version: number): Promise<FormState> {
	const result = await apiRequest(`/library/files/${fileId}/restore-version/${version}`, "POST")
	if (!result.ok) return fail(result.message)
	return done(`Version ${version} restored as current`)
}

/** Replaces the file's tags with the `names` in the form; the API creates new tags. */
export async function setFileTags(
	fileId: number,
	_prev: FormState,
	formData: FormData,
): Promise<FormState> {
	const names = z.array(tagName).safeParse(formData.getAll("names"))
	if (!names.success) return fail(names.error.issues[0]?.message)
	const result = await apiRequest(`/library/files/${fileId}/tags`, "PUT", { names: names.data })
	if (!result.ok) return fail(result.message)
	return done("Tags saved")
}

export async function renameTag(
	tagId: number,
	_prev: FormState,
	formData: FormData,
): Promise<FormState> {
	const name = tagName.safeParse(formData.get("name") ?? "")
	if (!name.success) return fail(name.error.issues[0]?.message)
	const result = await apiRequest(`/library/tags/${tagId}`, "PATCH", { name: name.data })
	if (!result.ok) return fail(result.message)
	return done("Tag renamed")
}

export async function mergeTag(
	tagId: number,
	_prev: FormState,
	formData: FormData,
): Promise<FormState> {
	const intoId = z.coerce
		.number()
		.int()
		.positive()
		.safeParse(formData.get("intoId") ?? "")
	if (!intoId.success || intoId.data === tagId) return fail("Choose another tag")
	const result = await apiRequest(`/library/tags/${tagId}/merge`, "POST", { intoId: intoId.data })
	if (!result.ok) return fail(result.message)
	return done("Tags merged")
}

export async function deleteTag(tagId: number): Promise<FormState> {
	const result = await apiRequest(`/library/tags/${tagId}`, "DELETE")
	if (!result.ok) return fail(result.message)
	return done("Tag deleted")
}

/** Restores a Trash item. `folderId` in the form applies when its old folder is still in Trash. */
export async function restoreTrashItem(
	type: "folder" | "file",
	id: number,
	_prev: FormState,
	formData: FormData,
): Promise<FormState> {
	const raw = formData.get("folderId")
	let body: { folderId?: number | null } = {}
	if (raw !== null) {
		const folderId = folderChoice.safeParse(raw)
		if (!folderId.success) return fail(folderId.error.issues[0]?.message)
		body = { folderId: folderId.data }
	}
	const result = await apiRequest(`/library/trash/${type}/${id}/restore`, "POST", body)
	if (!result.ok) return fail(result.message)
	return done("Restored")
}
