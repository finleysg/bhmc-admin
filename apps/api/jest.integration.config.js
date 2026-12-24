// Local-only API integration tests against a real MySQL database (bhmc_test).
// Run test/integration/setup-db.sh first. Not part of `pnpm test` or CI.
module.exports = {
	preset: "ts-jest",
	testEnvironment: "node",
	roots: ["<rootDir>/test/integration"],
	testMatch: ["**/*.int.test.ts"],
	moduleFileExtensions: ["ts", "tsx", "js", "jsx", "json"],
	globalSetup: "<rootDir>/test/integration/support/global-setup.ts",
	// The emails never use code blocks, and loading its syntax highlighter (prismjs) takes over a
	// second in every test file.
	moduleNameMapper: {
		"^@react-email/code-block$": "<rootDir>/test/integration/support/empty.ts",
	},
	setupFiles: ["<rootDir>/test/integration/support/env.ts"],
	testTimeout: 30000,
}
