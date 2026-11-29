import { NextRequest } from "next/server"

import { fetchFormDataWithAuth } from "@/lib/api-proxy"

/** Uploads a document (multipart: file, title, documentType, year, eventId). Goes to NestJS. */
export async function POST(request: NextRequest) {
	return fetchFormDataWithAuth({
		request,
		backendPath: "/documents",
		method: "POST",
		formData: await request.formData(),
		apiBaseUrl: process.env.API_URL,
	})
}
