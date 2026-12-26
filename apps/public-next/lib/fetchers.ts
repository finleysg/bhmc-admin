const API_URL = process.env.API_URL || "http://api:3333"

interface FetchApiOptions {
	revalidate?: number | false
	tags?: string[]
}

/** A public (unauthenticated) NestJS API read, cached for an hour unless told otherwise. */
export async function fetchApi<T>(path: string, options?: FetchApiOptions): Promise<T> {
	const url = `${API_URL}${path}`
	const response = await fetch(url, {
		next: { revalidate: options?.revalidate ?? 3600, tags: options?.tags },
	})

	if (!response.ok) {
		throw new Error(`API error: ${response.status} ${response.statusText} for ${path}`)
	}

	return response.json() as Promise<T>
}

/** A NestJS API read as the signed-in member, never cached. */
export async function fetchApiAuthenticated<T>(path: string): Promise<T> {
	const { cookies } = await import("next/headers")
	const cookieStore = await cookies()
	const token = cookieStore.get("access_token")?.value
	if (!token) {
		throw new Error("Not authenticated")
	}

	const url = `${API_URL}${path}`
	const response = await fetch(url, {
		headers: { Authorization: `Token ${token}` },
		cache: "no-store",
	})

	if (!response.ok) {
		throw new Error(`API error: ${response.status} ${response.statusText} for ${path}`)
	}

	return response.json() as Promise<T>
}
