"use client"

import { useState } from "react"

import { X } from "lucide-react"

import type { LibraryTagRef } from "@repo/domain/types"

import { Alert, AlertDescription } from "@/components/shadcn/alert"
import { Badge } from "@/components/shadcn/badge"
import { Button } from "@/components/shadcn/button"
import { Checkbox } from "@/components/shadcn/checkbox"
import {
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
} from "@/components/shadcn/command"
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/shadcn/dialog"
import { Field, FieldLabel } from "@/components/shadcn/field"

import { tagFiles } from "../actions"
import { useFormAction } from "@/components/forms/use-form-action"

interface BulkTagDialogProps {
	open: boolean
	onOpenChange: (open: boolean) => void
	fileIds: number[]
	/** Tags on any of the selected files, offered for removal. */
	selectedTags: LibraryTagRef[]
	/** Every tag, to add from. */
	allTags: LibraryTagRef[]
	onDone: () => void
}

/** Adds tags to, and removes tags from, several files, keeping their other tags. */
export function BulkTagDialog({ open, onOpenChange, onDone, ...props }: BulkTagDialogProps) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			{/* Many tags to remove can outgrow the screen; scroll so Save stays reachable. */}
			<DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
				{open && (
					<BulkTagForm
						{...props}
						onDone={() => {
							onOpenChange(false)
							onDone()
						}}
					/>
				)}
			</DialogContent>
		</Dialog>
	)
}

const lower = (s: string) => s.toLocaleLowerCase()

function BulkTagForm({
	fileIds,
	selectedTags,
	allTags,
	onDone,
}: Omit<BulkTagDialogProps, "open" | "onOpenChange">) {
	const [add, setAdd] = useState<string[]>([])
	const [remove, setRemove] = useState<string[]>([])
	const [search, setSearch] = useState("")
	const { error, isPending, onSubmit } = useFormAction(
		(prev, formData) => tagFiles(fileIds, prev, formData),
		onDone,
	)

	const typed = search.trim().replace(/\s+/g, " ")
	const choices = allTags.filter((t) => !add.some((a) => lower(a) === lower(t.name)))
	const exists = allTags.some((t) => lower(t.name) === lower(typed))
	const addTag = (name: string) => {
		setAdd((prev) => [...prev, name])
		setRemove((prev) => prev.filter((r) => lower(r) !== lower(name)))
		setSearch("")
	}
	const toggleRemove = (name: string, checked: boolean) => {
		setRemove((prev) => (checked ? [...prev, name] : prev.filter((r) => r !== name)))
		if (checked) setAdd((prev) => prev.filter((a) => lower(a) !== lower(name)))
	}
	const count = fileIds.length === 1 ? "1 file" : `${fileIds.length} files`

	return (
		<form onSubmit={onSubmit} className="space-y-4">
			<DialogHeader>
				<DialogTitle>Tag {count}</DialogTitle>
				<DialogDescription>Each file keeps any tags you don’t remove.</DialogDescription>
			</DialogHeader>
			{add.map((name) => (
				<input key={name} type="hidden" name="add" value={name} />
			))}
			{remove.map((name) => (
				<input key={name} type="hidden" name="remove" value={name} />
			))}

			<Field>
				<FieldLabel htmlFor="bulk-tag-search">Add tags</FieldLabel>
				{add.length > 0 && (
					<ul className="flex flex-wrap gap-2" aria-label="Tags to add">
						{add.map((name) => (
							<li key={name}>
								<Badge variant="secondary" className="gap-1 pr-1">
									{name}
									<button
										type="button"
										onClick={() => setAdd((prev) => prev.filter((a) => a !== name))}
										aria-label={`Don’t add ${name}`}
										className="rounded-sm p-0.5 hover:bg-background"
									>
										<X className="size-3" />
									</button>
								</Badge>
							</li>
						))}
					</ul>
				)}
				<Command className="rounded-md border">
					<CommandInput
						id="bulk-tag-search"
						placeholder="Find or create a tag"
						value={search}
						onValueChange={setSearch}
					/>
					<CommandList className="max-h-40">
						<CommandEmpty>No matching tags.</CommandEmpty>
						<CommandGroup>
							{choices.map((tag) => (
								<CommandItem key={tag.id} value={tag.name} onSelect={() => addTag(tag.name)}>
									{tag.name}
								</CommandItem>
							))}
						</CommandGroup>
						{typed && !exists && !add.some((a) => lower(a) === lower(typed)) && (
							// Always offered: cmdk's filter would match it against the raw input.
							<CommandGroup forceMount>
								<CommandItem value={`create ${typed}`} onSelect={() => addTag(typed)} forceMount>
									Create ‘{typed}’
								</CommandItem>
							</CommandGroup>
						)}
					</CommandList>
				</Command>
			</Field>

			{selectedTags.length > 0 && (
				<fieldset className="space-y-2">
					<legend className="text-sm font-medium">Remove tags</legend>
					{selectedTags.map((tag) => (
						<Field key={tag.id} orientation="horizontal">
							<Checkbox
								id={`bulk-remove-${tag.id}`}
								checked={remove.includes(tag.name)}
								onCheckedChange={(checked) => toggleRemove(tag.name, checked === true)}
							/>
							<FieldLabel htmlFor={`bulk-remove-${tag.id}`} className="font-normal">
								{tag.name}
							</FieldLabel>
						</Field>
					))}
				</fieldset>
			)}

			{error && (
				<Alert variant="destructive">
					<AlertDescription>{error}</AlertDescription>
				</Alert>
			)}
			<DialogFooter>
				<Button type="submit" disabled={isPending || (add.length === 0 && remove.length === 0)}>
					{isPending ? "Saving..." : "Save tags"}
				</Button>
			</DialogFooter>
		</form>
	)
}
