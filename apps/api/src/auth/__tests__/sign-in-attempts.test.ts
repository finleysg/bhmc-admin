import { SignInAttempts } from "../sign-in-attempts"

describe("SignInAttempts", () => {
	afterEach(() => jest.useRealTimers())

	it("allows more tries once the window passes, and keeps no expired entries", () => {
		jest.useFakeTimers()
		const attempts = new SignInAttempts()
		const reserve = () => attempts.reserve("A@example.com ", "192.0.2.1")
		for (let i = 0; i < 5; i++) expect(reserve()).toBe(true)
		expect(reserve()).toBe(false)
		for (let i = 0; i < 100; i++) attempts.reserve(`${i}@example.com`, "192.0.2.1")

		jest.advanceTimersByTime(15 * 60_000)

		expect(reserve()).toBe(true)
		expect((attempts as unknown as { attempts: Map<string, unknown> }).attempts.size).toBe(1)
	})
})
