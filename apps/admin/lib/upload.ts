/**
 * Sends a multipart form from the browser to one of the admin's upload routes (app/api),
 * which pass it on to the NestJS API. Server Actions can't carry large files, so uploads
 * take this path; everything else uses Server Actions.
 */
export type UploadResult<T> = { ok: true; data: T } | { ok: false; message: string }

export async function sendForm<T>(
	url: string,
	method: "POST" | "PATCH",
	body: FormData,
): Promise<UploadResult<T>> {
	try {
		const res = await fetch(url, { method, body })
		const json: unknown = await res.json().catch(() => null)
		if (res.ok) return { ok: true, data: json as T }
		return { ok: false, message: uploadError(json, res.status) }
	} catch {
		return { ok: false, message: "Upload failed. Check your connection." }
	}
}

function uploadError(body: unknown, status: number): string {
	const b = body as { message?: string | string[]; error?: string } | null
	const message = Array.isArray(b?.message) ? b.message.join(", ") : (b?.message ?? b?.error)
	if (message) return message
	return status === 413 ? "The file is too large" : `Upload failed (${status})`
}
