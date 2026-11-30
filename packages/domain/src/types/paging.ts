/** One page of a list (admin modernization: ADR 0008). */
export interface Page<T> {
	items: T[]
	/** How many items match the filters, across every page. */
	total: number
	/** 1-based. */
	page: number
	pageSize: number
}

/** The page sizes a list offers; the first is the default. */
export const PAGE_SIZES = [25, 50, 100] as const

export type PageSize = (typeof PAGE_SIZES)[number]

export const DEFAULT_PAGE_SIZE: PageSize = PAGE_SIZES[0]

/** A choice for a select input, from a resource's unpaged /choices endpoint. */
export interface Choice {
	id: number
	name: string
}
