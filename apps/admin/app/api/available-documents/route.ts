import { type NextRequest } from "next/server"

import { fetchWithAuth } from "@/lib/api-proxy"

/** Documents an announcement can attach. Goes to NestJS. */
export async function GET(request: NextRequest) {
	return fetchWithAuth({ request, backendPath: "/documents", apiBaseUrl: process.env.API_URL })
}
