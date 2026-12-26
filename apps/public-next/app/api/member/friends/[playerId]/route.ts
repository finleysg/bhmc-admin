import { NextRequest } from "next/server"

import { fetchWithAuth } from "@/lib/api-proxy"

interface RouteContext {
	params: Promise<{ playerId: string }>
}

export async function POST(request: NextRequest, { params }: RouteContext) {
	const { playerId } = await params
	return fetchWithAuth({ request, backendPath: `/member/friends/${playerId}`, method: "POST" })
}

export async function DELETE(request: NextRequest, { params }: RouteContext) {
	const { playerId } = await params
	return fetchWithAuth({ request, backendPath: `/member/friends/${playerId}`, method: "DELETE" })
}
