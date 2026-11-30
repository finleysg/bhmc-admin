import { render, screen } from "@testing-library/react"
import { redirect } from "next/navigation"

import type { Page } from "@repo/domain/types"

import { parseListParams } from "@/lib/list-params"

import { ListPage } from "../list-page"

jest.mock("next/navigation", () => ({
	redirect: jest.fn((url: string) => {
		throw new Error(`redirect:${url}`)
	}),
	usePathname: () => "/club/aces",
	useRouter: () => ({ replace: jest.fn() }),
}))

const page = (overrides: Partial<Page<unknown>>): Page<unknown> => ({
	items: [],
	total: 0,
	page: 1,
	pageSize: 25,
	...overrides,
})

function renderList(p: Page<unknown>, search: Record<string, string> = {}) {
	return render(
		<ListPage
			title="Aces"
			filters={null}
			page={p}
			basePath="/club/aces"
			params={parseListParams(search, ["season"])}
			emptyMessage="No aces match."
		>
			<p>rows</p>
		</ListPage>,
	)
}

describe("ListPage", () => {
	beforeEach(() => jest.mocked(redirect).mockClear())

	it("sends a page past the end to the last page, keeping the filters", () => {
		// 25 left after deleting the only record on page 2 of 26.
		expect(() => renderList(page({ page: 2, total: 25 }), { page: "2", season: "2026" })).toThrow(
			"redirect:/club/aces?season=2026",
		)
	})

	it("goes to page 1 when nothing matches any more", () => {
		expect(() => renderList(page({ page: 3, total: 0 }), { page: "3" })).toThrow(
			"redirect:/club/aces",
		)
	})

	it("shows the range and links to the other pages", () => {
		renderList(page({ items: [1], page: 2, total: 26 }), { page: "2" })

		expect(screen.getByText("26–26 of 26")).toBeInTheDocument()
		expect(screen.getByRole("link", { name: "Previous page" })).toHaveAttribute(
			"href",
			"/club/aces",
		)
		expect(screen.getByRole("link", { name: "2" })).toHaveAttribute("aria-current", "page")
		expect(redirect).not.toHaveBeenCalled()
	})

	it("shows the empty message when nothing matches", () => {
		renderList(page({}))

		expect(screen.getByText("No aces match.")).toBeInTheDocument()
		expect(screen.getByText("0–0 of 0")).toBeInTheDocument()
		expect(screen.queryByRole("link", { name: "Previous page" })).not.toBeInTheDocument()
	})
})
