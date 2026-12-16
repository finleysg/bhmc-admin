import { NextRequest, NextResponse } from "next/server"

const API_URL = process.env.API_URL || "http://api:3333"

/**
 * Passes the contact form to the API, with nginx's X-Forwarded-For so the API's rate limit
 * sees the visitor's IP rather than this server's.
 */
export async function POST(request: NextRequest) {
	try {
		const forwardedFor = request.headers.get("x-forwarded-for")
		const response = await fetch(`${API_URL}/public/contact`, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				...(forwardedFor ? { "X-Forwarded-For": forwardedFor } : {}),
			},
			body: await request.text(),
		})
		if (response.ok) return new NextResponse(null, { status: 204 })
		const text = await response.text()
		let body: unknown
		try {
			body = JSON.parse(text)
		} catch {
			body = { message: text }
		}
		return NextResponse.json(body, { status: response.status })
	} catch (error) {
		console.error("Error sending contact message:", error)
		return NextResponse.json({ message: "Internal server error" }, { status: 500 })
	}
}
