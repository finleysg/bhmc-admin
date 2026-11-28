import { NextRequest } from "next/server"

import { fetchFormDataWithAuth } from "@/lib/api-proxy"

/** Uploads a new version of a file. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
	const { id } = await params
	return fetchFormDataWithAuth({
		request,
		backendPath: `/library/files/${encodeURIComponent(id)}/versions`,
		method: "POST",
		formData: await request.formData(),
		apiBaseUrl: process.env.API_URL,
	})
}
