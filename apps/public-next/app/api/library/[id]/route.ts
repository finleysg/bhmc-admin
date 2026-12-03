import { NextRequest, NextResponse } from "next/server"

const API_URL = process.env.API_URL || "http://api:3333"

/**
 * Opens a document published from the club's document library. The API answers with a redirect
 * to a short-lived signed link; passing it on keeps public links on this site and permanent.
 * `?download=1` downloads instead of opening.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
	const { id } = await params
	if (!/^\d+$/.test(id)) return new NextResponse("Not found", { status: 404 })

	const download = request.nextUrl.searchParams.get("download") ? "?download=1" : ""
	const response = await fetch(`${API_URL}/public/library/${id}${download}`, {
		redirect: "manual",
		cache: "no-store",
	})
	const location = response.headers.get("location")
	if (response.status !== 302 || !location) {
		return new NextResponse("Not found", { status: response.status === 404 ? 404 : 502 })
	}

	const redirect = NextResponse.redirect(location, 302)
	redirect.headers.set("Cache-Control", "no-store")
	return redirect
}
