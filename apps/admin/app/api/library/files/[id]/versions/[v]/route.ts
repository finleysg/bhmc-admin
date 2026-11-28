import { NextRequest, NextResponse } from "next/server"

import { fetchWithAuth } from "@/lib/api-proxy"

/**
 * Opens or downloads a version: asks the API for a short-lived signed URL (it checks
 * access first) and redirects to it. `?disposition=inline|attachment` is passed through.
 */
export async function GET(
	request: NextRequest,
	{ params }: { params: Promise<{ id: string; v: string }> },
) {
	const { id, v } = await params
	const response = await fetchWithAuth({
		request,
		backendPath: `/library/files/${encodeURIComponent(id)}/versions/${encodeURIComponent(v)}/url`,
	})
	if (!response.ok) return response

	const { url } = (await response.json()) as { url: string }
	return NextResponse.redirect(url, 302)
}
