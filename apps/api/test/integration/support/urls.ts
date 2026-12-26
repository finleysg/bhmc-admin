/** The database created by setup-db.sh. Tests never write to it; each Jest worker gets a copy. */
export const TEMPLATE_URL =
	process.env.INTEGRATION_DATABASE_URL ?? "mysql://gg:integration@localhost:25060/bhmc_test"

export const dbNameOf = (url: string) => new URL(url).pathname.slice(1)

// Tests drop databases and delete rows. Never let them near one not named *_test.
if (!dbNameOf(TEMPLATE_URL).endsWith("_test")) {
	throw new Error(
		`Integration tests refuse to run against "${dbNameOf(TEMPLATE_URL)}" (must end in _test)`,
	)
}

/** A worker's own database: bhmc_test becomes bhmc_1_test, bhmc_2_test, … */
export function workerUrl(workerId: number | string): string {
	const url = new URL(TEMPLATE_URL)
	url.pathname = url.pathname.replace(/_test$/, `_${workerId}_test`)
	return url.toString()
}
