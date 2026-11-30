"use client"

import { useEffect, useState } from "react"
import { useDebounceValue } from "usehooks-ts"

import { Check, ChevronsUpDown } from "lucide-react"

import type { Player, RecordPlayer } from "@repo/domain/types"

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

interface PlayerPickerProps {
	id?: string
	/** The form field that carries the chosen player's id. */
	name: string
	defaultPlayer?: RecordPlayer | null
	disabled?: boolean
	invalid?: boolean
}

const MIN_CHARS = 3

/** Picks one player by name, GHIN, or email, searching as you type. */
export function PlayerPicker({ id, name, defaultPlayer, disabled, invalid }: PlayerPickerProps) {
	const [open, setOpen] = useState(false)
	const [selected, setSelected] = useState<RecordPlayer | null>(defaultPlayer ?? null)
	const [search, setSearch] = useState("")
	const [debounced] = useDebounceValue(search, 300)
	const [results, setResults] = useState<Player[]>([])
	const [loading, setLoading] = useState(false)

	useEffect(() => {
		if (debounced.trim().length < MIN_CHARS) {
			setResults([])
			return
		}
		const controller = new AbortController()
		setLoading(true)
		fetch(`/api/registration/players?${new URLSearchParams({ searchText: debounced.trim() })}`, {
			signal: controller.signal,
		})
			.then((res) => (res.ok ? (res.json() as Promise<Player[]>) : []))
			.then(setResults)
			.catch(() => {
				if (!controller.signal.aborted) setResults([])
			})
			.finally(() => {
				if (!controller.signal.aborted) setLoading(false)
			})
		return () => controller.abort()
	}, [debounced])

	const choose = (player: Player) => {
		setSelected({ id: player.id, firstName: player.firstName, lastName: player.lastName })
		setOpen(false)
		setSearch("")
	}

	const empty =
		search.trim().length < MIN_CHARS
			? `Type at least ${MIN_CHARS} characters`
			: loading
				? "Searching..."
				: "No players found"

	return (
		<>
			<input type="hidden" name={name} value={selected?.id ?? ""} />
			<Popover open={open} onOpenChange={setOpen}>
				<PopoverTrigger asChild>
					<Button
						id={id}
						type="button"
						variant="outline"
						role="combobox"
						aria-expanded={open}
						aria-invalid={invalid}
						disabled={disabled}
						className="w-full justify-between font-normal"
					>
						{selected ? `${selected.firstName} ${selected.lastName}` : "Choose a player"}
						<ChevronsUpDown className="opacity-50" />
					</Button>
				</PopoverTrigger>
				<PopoverContent className="w-(--radix-popover-trigger-width) p-0" align="start">
					<Command shouldFilter={false}>
						<CommandInput
							placeholder="Name, GHIN, or email"
							value={search}
							onValueChange={setSearch}
						/>
						<CommandList>
							<CommandEmpty>{empty}</CommandEmpty>
							<CommandGroup>
								{results.map((player) => (
									<CommandItem
										key={player.id}
										value={String(player.id)}
										onSelect={() => choose(player)}
									>
										<Check className={selected?.id === player.id ? "opacity-100" : "opacity-0"} />
										<span>
											{player.firstName} {player.lastName}
										</span>
										{player.email && (
											<span className="ml-auto truncate text-xs text-muted-foreground">
												{player.email}
											</span>
										)}
									</CommandItem>
								))}
							</CommandGroup>
						</CommandList>
					</Command>
				</PopoverContent>
			</Popover>
		</>
	)
}
