import { NextRequest } from "next/server"

import { fetchFormDataWithAuth } from "@/lib/api-proxy"

/** Uploads a club photo (multipart: raw_image, year, caption, tags joined by "|"). Goes to NestJS. */
export async function POST(request: NextRequest) {
	return fetchFormDataWithAuth({
		request,
		backendPath: "/photos",
		method: "POST",
		formData: await request.formData(),
		apiBaseUrl: process.env.API_URL,
	})
}
