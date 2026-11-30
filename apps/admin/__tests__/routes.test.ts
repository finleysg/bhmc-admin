/**
 * @jest-environment node
 *
 * ADR 0008: every listing page (one that renders ListPage) has an addressable detail page for
 * each record, a dynamic [...] route beside it, and a /new page when it offers one (passes
 * `newHref` to ListPage). A read-only list leaves out `newHref`.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { dirname, join, relative } from "node:path"

const APP = join(__dirname, "..", "app")

function pages(dir: string): string[] {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name)
		if (statSync(path).isDirectory()) return pages(path)
		return name === "page.tsx" ? [path] : []
	})
}

const listingPages = pages(APP).filter((path) => /<ListPage\b/.test(readFileSync(path, "utf8")))

describe("admin routes (ADR 0008)", () => {
	it("finds the listing pages", () => {
		expect(listingPages.length).toBeGreaterThan(0)
	})

	it.each(listingPages.map((path) => [relative(APP, dirname(path)) || "/", path]))(
		"%s has a detail page for each record and a /new page",
		(_, path) => {
			const dir = dirname(path)
			const detail = readdirSync(dir).find(
				(name) =>
					/^\[[^.\]]+\]$/.test(name) &&
					statSync(join(dir, name)).isDirectory() &&
					existsSync(join(dir, name, "page.tsx")),
			)
			expect({ route: relative(APP, dir), detail: detail ?? null }).toEqual({
				route: relative(APP, dir),
				detail: expect.any(String) as string,
			})

			const offersNew = /\bnewHref=/.test(readFileSync(path, "utf8"))
			if (offersNew) {
				expect({
					route: relative(APP, dir),
					hasNew: existsSync(join(dir, "new", "page.tsx")),
				}).toEqual({
					route: relative(APP, dir),
					hasNew: true,
				})
			}
		},
	)
})
