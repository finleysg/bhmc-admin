import { NextRequest } from "next/server"

import { fetchFormDataWithAuth } from "@/lib/api-proxy"

/**
 * Posts an event's documents (Golf Genius reports): each is filed in the document library and
 * published. A route handler, not a server action, so files up to 50 MB fit.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
	const { id } = await params
	return fetchFormDataWithAuth({
		request,
		backendPath: `/events/${encodeURIComponent(id)}/documents/files`,
		method: "POST",
		formData: await request.formData(),
		apiBaseUrl: process.env.API_URL,
	})
}
