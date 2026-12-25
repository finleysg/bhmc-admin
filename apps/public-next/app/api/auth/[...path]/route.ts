import { NextRequest, NextResponse } from "next/server"

const API_URL = process.env.API_URL || "http://api:3333"

async function proxyToApi(request: NextRequest): Promise<NextResponse> {
	const url = new URL(request.url)
	const segments = url.pathname.replace("/api/auth/", "")

	let apiPath: string
	switch (segments) {
		case "login":
			apiPath = "/auth/token/login"
			break
		case "logout":
			apiPath = "/auth/token/logout"
			break
		case "me":
			apiPath = "/auth/users/me"
			break
		case "register":
			apiPath = "/auth/users"
			break
		case "reset-password":
			apiPath = "/auth/users/reset_password"
			break
		case "reset-password-confirm":
			apiPath = "/auth/users/reset_password_confirm"
			break
		case "activation":
			apiPath = "/auth/users/activation"
			break
		default:
			return NextResponse.json({ error: "Not found" }, { status: 404 })
	}

	const backendUrl = `${API_URL}${apiPath}`

	const headers: HeadersInit = {}
	const cookie = request.cookies.get("access_token")
	if (cookie) {
		headers["Authorization"] = `Token ${cookie.value}`
	}

	const contentType = request.headers.get("content-type")
	if (contentType) {
		headers["Content-Type"] = contentType
	}

	// The API's sign-in and sign-up limits need the visitor's IP rather than this server's.
	const forwardedFor = request.headers.get("x-forwarded-for")
	if (forwardedFor) {
		headers["X-Forwarded-For"] = forwardedFor
	}

	let body: string | undefined
	if (request.method === "POST") {
		body = await request.text()
	}

	const response = await fetch(backendUrl, {
		method: request.method,
		headers,
		...(body ? { body } : {}),
	})

	if (response.status === 204) {
		const res = new NextResponse(null, { status: 204 })
		// Forward set-cookie headers from the API (token clear on logout)
		const setCookie = response.headers.getSetCookie()
		for (const c of setCookie) {
			res.headers.append("Set-Cookie", c)
		}
		return res
	}

	const data = await response.text()
	const res = new NextResponse(data, {
		status: response.status,
		headers: { "Content-Type": response.headers.get("Content-Type") || "application/json" },
	})

	// Forward set-cookie headers from the API (token on login)
	const setCookie = response.headers.getSetCookie()
	for (const c of setCookie) {
		res.headers.append("Set-Cookie", c)
	}

	return res
}

export async function GET(request: NextRequest) {
	return proxyToApi(request)
}

export async function POST(request: NextRequest) {
	return proxyToApi(request)
}
