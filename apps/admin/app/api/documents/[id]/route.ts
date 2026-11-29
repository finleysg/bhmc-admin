import { NextRequest } from "next/server"

import { fetchFormDataWithAuth } from "@/lib/api-proxy"

/** Changes a document's details and, with `file`, replaces its file. Goes to NestJS. */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
	const { id } = await params
	return fetchFormDataWithAuth({
		request,
		backendPath: `/documents/${encodeURIComponent(id)}`,
		method: "PATCH",
		formData: await request.formData(),
		apiBaseUrl: process.env.API_URL,
	})
}
