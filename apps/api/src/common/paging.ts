import { BadRequestException } from "@nestjs/common"
import { DEFAULT_PAGE_SIZE, PAGE_SIZES, type Page } from "@repo/domain/types"

export interface Paging {
	page: number
	pageSize: number
	offset: number
}

/**
 * The page a list request asks for (ADR 0008). `page` is 1-based; `pageSize` must be one of
 * PAGE_SIZES. Missing values take the defaults; bad ones are a 400.
 */
export function parsePaging(query: { page?: string; pageSize?: string }): Paging {
	const page = query.page === undefined || query.page === "" ? 1 : Number(query.page)
	if (!Number.isInteger(page) || page < 1) {
		throw new BadRequestException("page must be a whole number of at least 1")
	}
	const pageSize =
		query.pageSize === undefined || query.pageSize === ""
			? DEFAULT_PAGE_SIZE
			: Number(query.pageSize)
	if (!(PAGE_SIZES as readonly number[]).includes(pageSize)) {
		throw new BadRequestException(`pageSize must be one of ${PAGE_SIZES.join(", ")}`)
	}
	return { page, pageSize, offset: (page - 1) * pageSize }
}

export function toPage<T>(items: T[], total: number, paging: Paging): Page<T> {
	return { items, total, page: paging.page, pageSize: paging.pageSize }
}

/** A search term from a query string: trimmed, and undefined when blank. */
export function searchTerm(value: string | undefined): string | undefined {
	const q = value?.trim()
	return q ? q : undefined
}

/** A LIKE pattern matching `term` anywhere, with LIKE's wildcards in it escaped. */
export function containing(term: string): string {
	return `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
}
