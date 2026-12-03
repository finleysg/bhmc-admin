import { NextRequest } from "next/server"

import { fetchWithAuth } from "@/lib/api-proxy"

export async function POST(
	request: NextRequest,
	{ params }: { params: Promise<{ id: string; job: string }> },
) {
	const { id, job } = await params

	return fetchWithAuth({
		request,
		backendPath: `/golfgenius/events/${id}/jobs/${job}`,
		method: "POST",
	})
}
