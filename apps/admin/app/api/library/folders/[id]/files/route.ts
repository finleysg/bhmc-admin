import { NextRequest } from "next/server"

import { fetchFormDataWithAuth } from "@/lib/api-proxy"

/** Uploads one file into a folder ("root" for the library root). Goes to NestJS, not Django. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
	const { id } = await params
	return fetchFormDataWithAuth({
		request,
		backendPath: `/library/folders/${encodeURIComponent(id)}/files`,
		method: "POST",
		formData: await request.formData(),
		apiBaseUrl: process.env.API_URL,
	})
}
