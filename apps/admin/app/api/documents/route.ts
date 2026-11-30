import { NextRequest } from "next/server"

import { fetchFormDataWithAuth, fetchWithAuth } from "@/lib/api-proxy"

/** One page of documents matching `q` (the announcement document picker's search). */
export async function GET(request: NextRequest) {
	return fetchWithAuth({ request, backendPath: "/documents" })
}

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
