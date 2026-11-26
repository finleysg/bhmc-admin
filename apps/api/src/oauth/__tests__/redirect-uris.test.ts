import { isAllowedRedirectUri } from "../redirect-uris"

describe("isAllowedRedirectUri", () => {
	it.each([
		"https://claude.ai/api/mcp/auth_callback",
		"https://claude.com/api/mcp/auth_callback",
		"http://localhost:53682/callback",
		"http://127.0.0.1:8080/oauth/callback",
		"http://[::1]:9000/cb",
	])("allows %s", (uri) => {
		expect(isAllowedRedirectUri(uri)).toBe(true)
	})

	it.each([
		"https://evil.example.com/callback",
		"https://claude.ai/other",
		"https://localhost/callback",
		"http://localhost.evil.com/callback",
		"http://user:pass@localhost/cb",
		"not a url",
	])("refuses %s", (uri) => {
		expect(isAllowedRedirectUri(uri)).toBe(false)
	})
})
