import { PAGE_SIZES } from "@repo/domain/types"

import { CliError } from "./errors"

/** The options every list command takes (ADR 0008). Lists print { items, total, page, pageSize }. */
export interface ListOptions {
	search?: string
	page?: string
	pageSize?: string
}

/** The API query string for a list: its search, page, page size, and any filters given. */
export function listQuery(
	options: ListOptions,
	filters: Record<string, string | number | undefined> = {},
): string {
	const params = new URLSearchParams()
	if (options.search?.trim()) params.set("q", options.search.trim())
	if (options.page !== undefined) {
		const page = Number(options.page)
		if (!Number.isInteger(page) || page < 1) throw new CliError(`Not a page: ${options.page}`)
		params.set("page", String(page))
	}
	if (options.pageSize !== undefined) {
		const size = Number(options.pageSize)
		if (!(PAGE_SIZES as readonly number[]).includes(size)) {
			throw new CliError(`--page-size must be one of ${PAGE_SIZES.join(", ")}`)
		}
		params.set("pageSize", String(size))
	}
	for (const [name, value] of Object.entries(filters)) {
		if (value !== undefined && value !== "") params.set(name, String(value))
	}
	const query = params.toString()
	return query ? `?${query}` : ""
}
