"use client"

import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"

import { ChevronsUpDown, Tag } from "lucide-react"

import type { LibraryTagView } from "@repo/domain/types"

import { Button } from "@/components/shadcn/button"
import {
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
} from "@/components/shadcn/command"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/shadcn/popover"

/** Picks a tag to list its files across folders (?tag=). */
export function TagFilter({
	tags,
	current,
	query,
}: {
	tags: LibraryTagView[]
	current?: string
	/** The search the tag view combines with, kept when choosing another tag. */
	query?: string
}) {
	const router = useRouter()
	const [open, setOpen] = useState(false)
	const [isPending, startTransition] = useTransition()

	const choose = (name: string | null) => {
		setOpen(false)
		const params = new URLSearchParams()
		if (name) params.set("tag", name)
		if (name && query) params.set("q", query)
		startTransition(() => router.push(params.size ? `/library?${params}` : "/library"))
	}

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<Button variant="outline" role="combobox" aria-expanded={open} disabled={isPending}>
					<Tag />
					{current ?? "Tags"}
					<ChevronsUpDown className="opacity-50" />
				</Button>
			</PopoverTrigger>
			<PopoverContent className="w-64 p-0" align="start">
				<Command>
					<CommandInput placeholder="Find a tag" />
					<CommandList>
						<CommandEmpty>No tags found.</CommandEmpty>
						<CommandGroup>
							{current && (
								<CommandItem value="__all" onSelect={() => choose(null)}>
									All files
								</CommandItem>
							)}
							{tags.map((tag) => (
								<CommandItem key={tag.id} value={tag.name} onSelect={() => choose(tag.name)}>
									<span className="flex-1">{tag.name}</span>
									<span className="text-xs text-muted-foreground">{tag.fileCount}</span>
								</CommandItem>
							))}
						</CommandGroup>
					</CommandList>
				</Command>
			</PopoverContent>
		</Popover>
	)
}
