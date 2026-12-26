import { createCourse, updateCourse } from "../actions"

jest.mock("next/headers", () => ({
	cookies: () => Promise.resolve({ get: () => ({ value: "token-123" }) }),
}))
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }))
jest.mock("next/navigation", () => ({
	redirect: jest.fn((url: string) => {
		throw new Error(`redirect:${url}`)
	}),
	notFound: jest.fn(),
}))

const respond = (status: number, body: unknown) =>
	Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response)

const form = (fields: Record<string, string>) => {
	const data = new FormData()
	for (const [k, v] of Object.entries(fields)) data.set(k, v)
	return data
}

const idle = { status: "idle" } as const

describe("course actions", () => {
	let fetchMock: jest.Mock

	beforeEach(() => {
		process.env.API_URL = "http://api.test"
		fetchMock = jest.fn()
		global.fetch = fetchMock
	})

	it("adds a course without a color and opens its page", async () => {
		fetchMock.mockReturnValueOnce(respond(201, { id: 5 }))

		await expect(
			createCourse(idle, form({ name: " East ", numberOfHoles: "9", color: "" })),
		).rejects.toThrow("redirect:/events/courses/5")
		expect(fetchMock).toHaveBeenCalledWith(
			"http://api.test/course-records",
			expect.objectContaining({
				method: "POST",
				body: JSON.stringify({ name: "East", numberOfHoles: 9, color: null }),
			}),
		)
	})

	it("saves each tee's color with the course", async () => {
		fetchMock.mockReturnValueOnce(respond(200, {}))

		const result = await updateCourse(
			5,
			[1, 2],
			idle,
			form({
				name: "East",
				numberOfHoles: "9",
				color: "#16a34a",
				"tee-1": "#ffffff",
				"tee-2": "",
			}),
		)

		expect(result.status).toBe("success")
		expect(fetchMock).toHaveBeenCalledWith(
			"http://api.test/course-records/5",
			expect.objectContaining({
				method: "PATCH",
				body: JSON.stringify({
					name: "East",
					numberOfHoles: 9,
					color: "#16a34a",
					tees: [
						{ id: 1, color: "#ffffff" },
						{ id: 2, color: null },
					],
				}),
			}),
		)
	})

	it("names each bad field without calling the API", async () => {
		const result = await updateCourse(
			5,
			[1],
			idle,
			form({ name: "", numberOfHoles: "9", color: "", "tee-1": "white" }),
		)

		expect(result).toMatchObject({
			status: "error",
			fieldErrors: {
				name: "Enter a name",
				"tee-1": "Use a color like #16a34a, or leave it blank",
			},
		})
		expect(fetchMock).not.toHaveBeenCalled()
	})
})
