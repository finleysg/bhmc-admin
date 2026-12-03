import { NextRequest } from "next/server"

import { fetchWithAuth } from "@/lib/api-proxy"

export async function POST(
	request: NextRequest,
	{ params }: { params: Promise<{ id: string; job: string }> },
) {
	const { id, job } = await params
	// Roster sync sends the plan id it previewed.
	const body: unknown = request.headers.get("content-type")?.includes("application/json")
		? await request.json()
		: undefined

	return fetchWithAuth({
		request,
		backendPath: `/golfgenius/events/${id}/jobs/${job}`,
		method: "POST",
		body,
	})
}
