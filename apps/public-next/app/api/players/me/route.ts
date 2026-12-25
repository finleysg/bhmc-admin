import { NextRequest } from "next/server"

import { fetchWithAuth } from "@/lib/api-proxy"

export async function GET(request: NextRequest) {
	return fetchWithAuth({ request, backendPath: "/member/player" })
}

export async function PUT(request: NextRequest) {
	const body: unknown = await request.json()
	return fetchWithAuth({ request, backendPath: "/member/player", method: "PUT", body })
}
