/** @jest-environment node */
import { NextRequest } from "next/server"

import { GET } from "../../app/api/library/[id]/route"

const call = (id: string, query = "") =>
	GET(new NextRequest(`http://localhost:3200/api/library/${id}${query}`), {
		params: Promise.resolve({ id }),
	})

describe("GET /api/library/[id]", () => {
	const fetchMock = jest.fn()

	beforeEach(() => {
		fetchMock.mockReset()
		global.fetch = fetchMock
	})

	it("passes on the API's redirect to the signed link, uncached", async () => {
		fetchMock.mockResolvedValue(
			new Response(null, { status: 302, headers: { location: "https://s3.test/signed" } }),
		)

		const res = await call("42")

		expect(fetchMock).toHaveBeenCalledWith(
			expect.stringMatching(/\/public\/library\/42$/),
			expect.objectContaining({ redirect: "manual" }),
		)
		expect(res.status).toBe(302)
		expect(res.headers.get("location")).toBe("https://s3.test/signed")
		expect(res.headers.get("cache-control")).toBe("no-store")
	})

	it("asks for a download with ?download=1", async () => {
		fetchMock.mockResolvedValue(
			new Response(null, { status: 302, headers: { location: "https://s3.test/signed" } }),
		)

		await call("42", "?download=1")

		expect(fetchMock).toHaveBeenCalledWith(
			expect.stringMatching(/\/public\/library\/42\?download=1$/),
			expect.anything(),
		)
	})

	it("answers 404 for an unpublished document or a bad id", async () => {
		fetchMock.mockResolvedValue(new Response("Not found", { status: 404 }))

		expect((await call("42")).status).toBe(404)
		expect((await call("abc")).status).toBe(404)
		expect(fetchMock).toHaveBeenCalledTimes(1)
	})
})
