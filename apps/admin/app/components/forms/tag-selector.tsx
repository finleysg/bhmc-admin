"use client"

import Link from "next/link"
import { useState } from "react"

import { Plus, X } from "lucide-react"

import { Badge } from "@/components/shadcn/badge"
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

interface TagSelectorProps {
	/** The chosen tag names. */
	value: string[]
	onChange: (names: string[]) => void
	/** Every existing tag, to pick from. */
	allTags: { id: number; name: string }[]
	disabled?: boolean
	/** Links each chosen tag, e.g. to the files that carry it. */
	tagHref?: (name: string) => string
	/** Labels the list of chosen tags for screen readers. */
	label?: string
}

const lower = (s: string) => s.toLocaleLowerCase()

/** Chosen tags as badges: remove one, or add an existing tag or a new one. */
export function TagSelector({
	value,
	onChange,
	allTags,
	disabled,
	tagHref,
	label = "Tags",
}: TagSelectorProps) {
	const [open, setOpen] = useState(false)
	const [search, setSearch] = useState("")

	const add = (name: string) => {
		setOpen(false)
		setSearch("")
		onChange([...value, name])
	}

	const typed = search.trim().replace(/\s+/g, " ")
	const choices = allTags.filter((t) => !value.some((c) => lower(c) === lower(t.name)))
	const exists = allTags.some((t) => lower(t.name) === lower(typed))
	const chosen = value.some((c) => lower(c) === lower(typed))

	return (
		<ul className="flex flex-wrap items-center gap-2" aria-label={label}>
			{value.map((name) => (
				<li key={name}>
					<Badge variant="secondary" className="gap-1 pr-1">
						{tagHref ? <Link href={tagHref(name)}>{name}</Link> : <span>{name}</span>}
						<button
							type="button"
							onClick={() => onChange(value.filter((c) => c !== name))}
							disabled={disabled}
							aria-label={`Remove tag ${name}`}
							className="rounded-sm p-0.5 hover:bg-background"
						>
							<X className="size-3" />
						</button>
					</Badge>
				</li>
			))}
			<li>
				<Popover open={open} onOpenChange={setOpen}>
					<PopoverTrigger asChild>
						<Button type="button" variant="outline" size="sm" disabled={disabled}>
							<Plus /> Add tag
						</Button>
					</PopoverTrigger>
					<PopoverContent className="w-64 p-0" align="start">
						<Command>
							<CommandInput
								placeholder="Find or create a tag"
								value={search}
								onValueChange={setSearch}
							/>
							<CommandList>
								<CommandEmpty>No matching tags.</CommandEmpty>
								<CommandGroup>
									{choices.map((tag) => (
										<CommandItem key={tag.id} value={tag.name} onSelect={() => add(tag.name)}>
											{tag.name}
										</CommandItem>
									))}
								</CommandGroup>
								{typed && !exists && !chosen && (
									// Always offered: cmdk's filter would match it against the raw input.
									<CommandGroup forceMount>
										<CommandItem value={`create ${typed}`} onSelect={() => add(typed)} forceMount>
											Create ‘{typed}’
										</CommandItem>
									</CommandGroup>
								)}
							</CommandList>
						</Command>
					</PopoverContent>
				</Popover>
			</li>
		</ul>
	)
}
