import { DEFAULT_PAGE_SIZE, PAGE_SIZES, type PageSize } from "@repo/domain/types"

/**
 * A list page's state, kept in the URL (ADR 0008): a search, declared filters, the page,
 * and the page size. Bad values fall back to the defaults instead of failing the page.
 */
export interface ListParams {
	q: string
	page: number
	pageSize: PageSize
	filters: Record<string, string>
}

export type SearchParams = Record<string, string | string[] | undefined>

const first = (value: string | string[] | undefined): string =>
	(Array.isArray(value) ? value[0] : value)?.trim() ?? ""

/** Reads a list's state from a page's `searchParams`; only the named filters are kept. */
export function parseListParams(
	searchParams: SearchParams,
	filterNames: string[] = [],
): ListParams {
	const page = Number(first(searchParams.page))
	const pageSize = Number(first(searchParams.pageSize))
	const filters: Record<string, string> = {}
	for (const name of filterNames) {
		const value = first(searchParams[name])
		if (value) filters[name] = value
	}
	return {
		q: first(searchParams.q),
		page: Number.isInteger(page) && page >= 1 ? page : 1,
		pageSize: (PAGE_SIZES as readonly number[]).includes(pageSize)
			? (pageSize as PageSize)
			: DEFAULT_PAGE_SIZE,
		filters,
	}
}

/** The URL search string for a list's state, leaving out defaults ("" when everything is default). */
export function listSearch(params: ListParams): string {
	const search = new URLSearchParams()
	if (params.q) search.set("q", params.q)
	for (const [name, value] of Object.entries(params.filters)) if (value) search.set(name, value)
	if (params.page > 1) search.set("page", String(params.page))
	if (params.pageSize !== DEFAULT_PAGE_SIZE) search.set("pageSize", String(params.pageSize))
	const query = search.toString()
	return query ? `?${query}` : ""
}

/** A link to the list at `basePath` with its state changed (e.g. another page). */
export function listHref(basePath: string, params: ListParams, change: Partial<ListParams> = {}) {
	return `${basePath}${listSearch({ ...params, ...change })}`
}

/** The API query string for a list: always the page and page size, then the search and filters. */
export function apiListQuery(params: ListParams): string {
	const search = new URLSearchParams({
		page: String(params.page),
		pageSize: String(params.pageSize),
	})
	if (params.q) search.set("q", params.q)
	for (const [name, value] of Object.entries(params.filters)) if (value) search.set(name, value)
	return `?${search}`
}

/**
 * Where a detail page returns to: the list it was opened from (`returnTo`), when that is a
 * path under `basePath` on this site, otherwise the list itself.
 */
export function returnPath(value: string | string[] | undefined, basePath: string): string {
	const path = first(value)
	const isUnderBase = path === basePath || path.startsWith(`${basePath}?`)
	return isUnderBase && !path.startsWith("//") ? path : basePath
}

/** A detail link that remembers the list it came from. */
export function detailHref(path: string, returnTo: string): string {
	return `${path}?${new URLSearchParams({ returnTo })}`
}
