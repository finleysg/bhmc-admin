import { NextRequest, NextResponse } from "next/server"

import { fetchWithAuth } from "@/lib/api-proxy"

/** The results PDF from the API, to preview before posting it. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
	const { id } = await params

	if (!id) {
		return NextResponse.json({ error: "Event ID is required" }, { status: 400 })
	}

	return fetchWithAuth({
		request,
		backendPath: `/events/${id}/results-pdf`,
		responseType: "binary",
	})
}
