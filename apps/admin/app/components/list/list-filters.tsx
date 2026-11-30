"use client"

import { usePathname, useRouter } from "next/navigation"
import { useEffect, useRef, useTransition } from "react"
import { useDebounceCallback } from "usehooks-ts"

import { Loader2, Search } from "lucide-react"

import { Input } from "@/components/shadcn/input"
import { Label } from "@/components/shadcn/label"
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/shadcn/select"

/** One select filter. Its "all" choice clears the filter. */
export interface SelectFilter {
	name: string
	label: string
	allLabel: string
	options: { value: string; label: string }[]
}

interface ListFiltersProps {
	/** The current search and filter values, from the URL. */
	q: string
	values: Record<string, string>
	searchLabel: string
	searchPlaceholder?: string
	selects?: SelectFilter[]
}

const ALL = "__all__"

/**
 * A list's search box and select filters (ADR 0008). They keep their state in the URL;
 * any change returns to the first page and keeps the page size.
 */
export function ListFilters({
	q,
	values,
	searchLabel,
	searchPlaceholder,
	selects = [],
}: ListFiltersProps) {
	const router = useRouter()
	const pathname = usePathname()
	const [isPending, startTransition] = useTransition()
	const input = useRef<HTMLInputElement>(null)

	// The latest state we asked for. window.location only changes when a navigation commits,
	// so merging into it would drop a change still in flight.
	const requested = useRef({ q, values })

	// Adopt URL changes that came from elsewhere (a link, back/forward) once ours have settled.
	useEffect(() => {
		if (isPending) return
		if (q !== requested.current.q && input.current) input.current.value = q
		requested.current = { q, values }
	}, [q, values, isPending])

	const navigate = (change: { q?: string; values?: Record<string, string> }) => {
		const next = {
			q: change.q ?? requested.current.q,
			values: { ...requested.current.values, ...change.values },
		}
		requested.current = next
		const params = new URLSearchParams(window.location.search)
		params.delete("page")
		if (next.q) params.set("q", next.q)
		else params.delete("q")
		for (const [name, value] of Object.entries(next.values)) {
			if (value) params.set(name, value)
			else params.delete(name)
		}
		const search = params.toString()
		startTransition(() => router.replace(search ? `${pathname}?${search}` : pathname))
	}

	const searchFor = useDebounceCallback((value: string) => navigate({ q: value.trim() }), 300)

	return (
		<div className="flex flex-col gap-4 sm:flex-row sm:items-end">
			<div className="grid flex-1 gap-2">
				<Label htmlFor="list-search">{searchLabel}</Label>
				<div className="relative">
					<Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
					<Input
						ref={input}
						id="list-search"
						type="search"
						className="bg-card pr-9 pl-9"
						placeholder={searchPlaceholder}
						defaultValue={q}
						onChange={(e) => searchFor(e.target.value)}
					/>
					{isPending && (
						<Loader2
							className="absolute top-1/2 right-3 size-4 -translate-y-1/2 animate-spin text-muted-foreground"
							aria-label="Loading"
						/>
					)}
				</div>
			</div>
			{selects.map((filter) => (
				<div key={filter.name} className="grid gap-2 sm:w-48">
					<Label htmlFor={`list-filter-${filter.name}`}>{filter.label}</Label>
					<Select
						value={values[filter.name] || ALL}
						onValueChange={(value) =>
							navigate({ values: { [filter.name]: value === ALL ? "" : value } })
						}
					>
						<SelectTrigger id={`list-filter-${filter.name}`} className="w-full bg-card">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value={ALL}>{filter.allLabel}</SelectItem>
							{filter.options.map((option) => (
								<SelectItem key={option.value} value={option.value}>
									{option.label}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</div>
			))}
		</div>
	)
}
