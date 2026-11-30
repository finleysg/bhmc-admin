import Link from "next/link"
import { redirect } from "next/navigation"
import type { ReactNode } from "react"

import type { Page } from "@repo/domain/types"

import { Button } from "@/components/shadcn/button"
import { listHref, type ListParams } from "@/lib/list-params"

import { ListPagination } from "./list-pagination"

interface ListPageProps {
	title: string
	description?: ReactNode
	/** The "New" button's link (/new). Leave out for read-only lists. */
	newHref?: string
	newLabel?: string
	/** The ListFilters for this list. */
	filters: ReactNode
	/** One page of records from a paged API endpoint. */
	page: Page<unknown>
	basePath: string
	params: ListParams
	/** Shown when no record matches. */
	emptyMessage: string
	/** The DataTable for `page.items`. */
	children: ReactNode
}

/**
 * The frame of every admin listing page (ADR 0008): heading, "New" link, filters, one page of
 * records, and pagination. It takes a Page, so a list can't skip server-side paging.
 */
export function ListPage({
	title,
	description,
	newHref,
	newLabel = "New",
	filters,
	page,
	basePath,
	params,
	emptyMessage,
	children,
}: ListPageProps) {
	// A page past the end (e.g. after deleting the only record on the last page) goes to the
	// last page that exists.
	const last = Math.max(1, Math.ceil(page.total / page.pageSize))
	if (page.page > last) redirect(listHref(basePath, params, { page: last }))

	return (
		<div className="mx-auto max-w-5xl space-y-6 md:py-8">
			<div className="flex flex-wrap items-end justify-between gap-2">
				<div className="space-y-1">
					<h2 className="font-heading text-2xl font-bold">{title}</h2>
					{description && <p className="text-muted-foreground">{description}</p>}
				</div>
				{newHref && (
					<Button asChild>
						<Link href={newHref}>{newLabel}</Link>
					</Button>
				)}
			</div>
			{filters}
			{page.items.length === 0 ? (
				<p className="py-8 text-center text-muted-foreground">{emptyMessage}</p>
			) : (
				children
			)}
			<ListPagination page={page} basePath={basePath} params={params} />
		</div>
	)
}
