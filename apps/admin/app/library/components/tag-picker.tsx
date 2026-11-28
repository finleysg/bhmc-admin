"use client"

import Link from "next/link"
import { useState } from "react"

import { Plus, X } from "lucide-react"

import type { LibraryTagRef } from "@repo/domain/types"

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

import { setFileTags } from "../actions"
import { tagHref } from "./tag-chips"
import { useFormAction } from "./use-form-action"

interface TagPickerProps {
	fileId: number
	tags: LibraryTagRef[]
	/** Every tag, to pick from. */
	allTags: LibraryTagRef[]
}

/** A file's tags: remove one, or add an existing tag or a new one. */
export function TagPicker({ fileId, tags, allTags }: TagPickerProps) {
	const [open, setOpen] = useState(false)
	const [search, setSearch] = useState("")
	const { error, isPending, submit } = useFormAction((prev, formData) =>
		setFileTags(fileId, prev, formData),
	)

	const save = (names: string[]) => {
		const formData = new FormData()
		for (const name of names) formData.append("names", name)
		submit(formData)
	}
	const current = tags.map((t) => t.name)
	const add = (name: string) => {
		setOpen(false)
		setSearch("")
		save([...current, name])
	}

	const typed = search.trim().replace(/\s+/g, " ")
	const lower = (s: string) => s.toLocaleLowerCase()
	const choices = allTags.filter((t) => !current.some((c) => lower(c) === lower(t.name)))
	const exists = allTags.some((t) => lower(t.name) === lower(typed))

	return (
		<div className="space-y-2">
			<ul className="flex flex-wrap items-center gap-2" aria-label="Tags">
				{tags.map((tag) => (
					<li key={tag.id}>
						<Badge variant="secondary" className="gap-1 pr-1">
							<Link href={tagHref(tag.name)}>{tag.name}</Link>
							<button
								type="button"
								onClick={() => save(current.filter((c) => c !== tag.name))}
								disabled={isPending}
								aria-label={`Remove tag ${tag.name}`}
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
							<Button variant="outline" size="sm" disabled={isPending}>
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
									{typed && !exists && (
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
			{error && <p className="text-sm text-destructive">{error}</p>}
		</div>
	)
}
