import Link from "next/link"

import { ChevronLeft, ChevronRight } from "lucide-react"

import type { Page } from "@repo/domain/types"

import { Button } from "@/components/shadcn/button"
import { listHref, type ListParams } from "@/lib/list-params"

import { PageSizeSelect } from "./page-size-select"

/** The page numbers to show: the first, the last, and two either side of the current one. */
function pageNumbers(current: number, last: number): (number | "…")[] {
	const shown = new Set([1, last, current - 2, current - 1, current, current + 1, current + 2])
	const numbers = [...shown].filter((n) => n >= 1 && n <= last).sort((a, b) => a - b)
	const out: (number | "…")[] = []
	for (const n of numbers) {
		const prev = out.at(-1)
		if (typeof prev === "number" && n - prev > 1) out.push("…")
		out.push(n)
	}
	return out
}

interface ListPaginationProps {
	page: Page<unknown>
	basePath: string
	params: ListParams
}

/** "26–50 of 120", links to other pages that keep the filters, and the page size. */
export function ListPagination({ page, basePath, params }: ListPaginationProps) {
	const last = Math.max(1, Math.ceil(page.total / page.pageSize))
	const from = page.items.length === 0 ? 0 : (page.page - 1) * page.pageSize + 1
	const to = page.items.length === 0 ? 0 : (page.page - 1) * page.pageSize + page.items.length
	const href = (n: number) => listHref(basePath, params, { page: n })

	return (
		<nav
			aria-label="Pages"
			className="flex flex-col items-center justify-between gap-3 text-sm sm:flex-row"
		>
			<div className="flex items-center gap-3 text-muted-foreground">
				<span>
					{from}–{to} of {page.total}
				</span>
				<PageSizeSelect pageSize={page.pageSize} />
			</div>
			{(last > 1 || page.page > 1) && (
				<div className="flex items-center gap-1">
					<PageLink href={href(page.page - 1)} disabled={page.page <= 1} label="Previous page">
						<ChevronLeft />
					</PageLink>
					{pageNumbers(page.page, last).map((n, i) =>
						n === "…" ? (
							<span key={`gap-${i}`} className="px-2 text-muted-foreground">
								…
							</span>
						) : (
							<Button key={n} asChild size="sm" variant={n === page.page ? "default" : "ghost"}>
								<Link href={href(n)} aria-current={n === page.page ? "page" : undefined}>
									{n}
								</Link>
							</Button>
						),
					)}
					<PageLink href={href(page.page + 1)} disabled={page.page >= last} label="Next page">
						<ChevronRight />
					</PageLink>
				</div>
			)}
		</nav>
	)
}

function PageLink({
	href,
	disabled,
	label,
	children,
}: {
	href: string
	disabled: boolean
	label: string
	children: React.ReactNode
}) {
	if (disabled) {
		return (
			<Button size="sm" variant="ghost" disabled aria-label={label}>
				{children}
			</Button>
		)
	}
	return (
		<Button asChild size="sm" variant="ghost">
			<Link href={href} aria-label={label}>
				{children}
			</Link>
		</Button>
	)
}
