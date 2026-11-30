"use client"

import { useEffect, useState } from "react"
import { useDebounceValue } from "usehooks-ts"

import { Plus, X } from "lucide-react"

import {
	type AnnouncementDocument,
	type Document,
	DOCUMENT_TYPES,
	type DocumentTypeCode,
	type Page,
} from "@repo/domain/types"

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

interface DocumentPickerProps {
	/** The form field that carries each chosen document's id. */
	name: string
	defaultDocuments: AnnouncementDocument[]
	disabled?: boolean
}

const MIN_CHARS = 2

const typeLabel = (code: string) => DOCUMENT_TYPES[code as DocumentTypeCode] ?? code

/**
 * Attached documents as badges: remove one, or search the document library by title and add
 * one. The search runs on the server (ADR 0008), newest documents first.
 */
export function DocumentPicker({ name, defaultDocuments, disabled }: DocumentPickerProps) {
	const [chosen, setChosen] = useState<AnnouncementDocument[]>(defaultDocuments)
	const [open, setOpen] = useState(false)
	const [search, setSearch] = useState("")
	const [debounced] = useDebounceValue(search, 300)
	const [results, setResults] = useState<Document[]>([])
	const [loading, setLoading] = useState(false)

	useEffect(() => {
		if (debounced.trim().length < MIN_CHARS) {
			setResults([])
			return
		}
		const controller = new AbortController()
		setLoading(true)
		fetch(`/api/documents?${new URLSearchParams({ q: debounced.trim(), pageSize: "25" })}`, {
			signal: controller.signal,
		})
			.then((res) => (res.ok ? (res.json() as Promise<Page<Document>>) : null))
			.then((page) => setResults(page?.items ?? []))
			.catch(() => {
				if (!controller.signal.aborted) setResults([])
			})
			.finally(() => {
				if (!controller.signal.aborted) setLoading(false)
			})
		return () => controller.abort()
	}, [debounced])

	const add = (doc: Document) => {
		setChosen((prev) => [
			...prev,
			{ id: doc.id, title: doc.title, documentType: doc.documentType, year: doc.year },
		])
		setOpen(false)
		setSearch("")
	}

	const choices = results.filter((doc) => !chosen.some((c) => c.id === doc.id))
	const empty =
		search.trim().length < MIN_CHARS
			? `Type at least ${MIN_CHARS} characters`
			: loading
				? "Searching..."
				: "No documents found"

	return (
		<ul className="flex flex-wrap items-center gap-2" aria-label="Attached documents">
			{chosen.map((doc) => (
				<li key={doc.id}>
					<input type="hidden" name={name} value={doc.id} />
					<Badge variant="secondary" className="gap-1 pr-1">
						<span>
							{doc.title}
							{doc.year ? ` (${doc.year})` : ""}
						</span>
						<button
							type="button"
							onClick={() => setChosen((prev) => prev.filter((c) => c.id !== doc.id))}
							disabled={disabled}
							aria-label={`Remove ${doc.title}`}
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
							<Plus /> Attach document
						</Button>
					</PopoverTrigger>
					<PopoverContent className="w-80 p-0" align="start">
						<Command shouldFilter={false}>
							<CommandInput
								placeholder="Search by title"
								value={search}
								onValueChange={setSearch}
							/>
							<CommandList>
								<CommandEmpty>{empty}</CommandEmpty>
								<CommandGroup>
									{choices.map((doc) => (
										<CommandItem key={doc.id} value={String(doc.id)} onSelect={() => add(doc)}>
											<span className="truncate">
												{doc.title}
												{doc.year ? ` (${doc.year})` : ""}
											</span>
											<span className="ml-auto shrink-0 text-xs text-muted-foreground">
												{typeLabel(doc.documentType)}
											</span>
										</CommandItem>
									))}
								</CommandGroup>
							</CommandList>
						</Command>
					</PopoverContent>
				</Popover>
			</li>
		</ul>
	)
}
