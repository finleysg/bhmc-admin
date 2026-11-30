"use client"

import { usePathname, useRouter } from "next/navigation"
import { useTransition } from "react"

import { DEFAULT_PAGE_SIZE, PAGE_SIZES } from "@repo/domain/types"

import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/shadcn/select"

/** Changes how many rows a list shows, returning to its first page. */
export function PageSizeSelect({ pageSize }: { pageSize: number }) {
	const router = useRouter()
	const pathname = usePathname()
	const [, startTransition] = useTransition()

	const change = (value: string) => {
		const params = new URLSearchParams(window.location.search)
		params.delete("page")
		if (Number(value) === DEFAULT_PAGE_SIZE) params.delete("pageSize")
		else params.set("pageSize", value)
		const search = params.toString()
		startTransition(() => router.replace(search ? `${pathname}?${search}` : pathname))
	}

	return (
		<Select value={String(pageSize)} onValueChange={change}>
			<SelectTrigger size="sm" className="w-28" aria-label="Rows per page">
				<SelectValue />
			</SelectTrigger>
			<SelectContent>
				{PAGE_SIZES.map((size) => (
					<SelectItem key={size} value={String(size)}>
						{size} rows
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	)
}
