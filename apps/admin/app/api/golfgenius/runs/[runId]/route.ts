import { NextRequest } from "next/server"

import { fetchWithAuth } from "@/lib/api-proxy"

export async function GET(
	request: NextRequest,
	{ params }: { params: Promise<{ runId: string }> },
) {
	const { runId } = await params

	return fetchWithAuth({
		request,
		backendPath: `/golfgenius/runs/${runId}`,
	})
}
