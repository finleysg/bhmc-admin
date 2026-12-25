import { NextRequest, NextResponse } from "next/server"

export async function POST(request: NextRequest) {
	try {
		const token = request.cookies.get("access_token")?.value
		if (!token) {
			return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
		}

		const apiUrl = process.env.API_URL
		if (!apiUrl) {
			return NextResponse.json({ error: "API URL not configured" }, { status: 500 })
		}

		const body: unknown = await request.json()

		const response = await fetch(`${apiUrl}/auth/users/set_password`, {
			method: "POST",
			headers: {
				Authorization: `Token ${token}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify(body),
		})

		if (!response.ok) {
			const errorText = await response.text()
			let errorBody: unknown
			try {
				errorBody = JSON.parse(errorText)
			} catch {
				errorBody = { error: errorText }
			}
			return NextResponse.json(errorBody, { status: response.status })
		}

		// The old token stops working, so pass on the cookie holding the new one.
		const res = new NextResponse(null, { status: 204 })
		for (const c of response.headers.getSetCookie()) {
			res.headers.append("Set-Cookie", c)
		}
		return res
	} catch (error) {
		console.error("Error changing password:", error)
		return NextResponse.json({ error: "Internal server error" }, { status: 500 })
	}
}
