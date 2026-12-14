"use client"

import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useTransition } from "react"

import { Checkbox } from "@/components/shadcn/checkbox"
import { Label } from "@/components/shadcn/label"

/**
 * Shows events without registration (external events, meetings, deadlines) in the list.
 * Kept in the URL as `all=1` (ADR 0005).
 */
export function AllEventsToggle({ all }: { all: boolean }) {
	const router = useRouter()
	const pathname = usePathname()
	const searchParams = useSearchParams()
	const [isPending, startTransition] = useTransition()

	function onChange(checked: boolean) {
		const params = new URLSearchParams(searchParams.toString())
		if (checked) params.set("all", "1")
		else params.delete("all")
		startTransition(() => router.push(`${pathname}?${params.toString()}`))
	}

	return (
		<div className="flex items-center gap-2">
			<Checkbox
				id="all-events"
				checked={all}
				disabled={isPending}
				onCheckedChange={(checked) => onChange(checked === true)}
			/>
			<Label htmlFor="all-events">All events</Label>
		</div>
	)
}
