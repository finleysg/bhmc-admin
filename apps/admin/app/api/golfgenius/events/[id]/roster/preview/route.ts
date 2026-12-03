import { NextRequest } from "next/server"

import { fetchWithAuth } from "@/lib/api-proxy"

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
	const { id } = await params

	return fetchWithAuth({
		request,
		backendPath: `/golfgenius/events/${id}/roster/preview`,
		method: "POST",
	})
}
