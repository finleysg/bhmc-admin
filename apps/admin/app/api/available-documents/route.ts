import { type NextRequest, NextResponse } from "next/server"

import type { Document, Page } from "@repo/domain/types"

/**
 * Every document an announcement can attach, for the legacy announcements screen, which filters
 * them in the browser. It collects the API's pages. Convert that screen to a server-side search
 * (ADR 0008) when it is next touched.
 */
export async function GET(request: NextRequest) {
	const token = request.cookies.get("access_token")?.value
	if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

	const documents: Document[] = []
	for (let page = 1; ; page++) {
		const res = await fetch(`${process.env.API_URL}/documents?page=${page}&pageSize=100`, {
			headers: { Authorization: `Token ${token}` },
			cache: "no-store",
		})
		if (!res.ok)
			return NextResponse.json({ error: "Failed to load documents" }, { status: res.status })
		const body = (await res.json()) as Page<Document>
		documents.push(...body.items)
		if (body.items.length === 0 || documents.length >= body.total) break
	}
	return NextResponse.json(documents)
}
