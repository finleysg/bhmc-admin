"use client"

import type { EventGroupSlot } from "@repo/domain/types"

import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/shadcn/select"

/** One of the group's players, submitted as the form's slotId (chosen already when there is one). */
export function SlotSelect({
	id,
	players,
	invalid,
	disabled,
}: {
	id: string
	players: EventGroupSlot[]
	invalid: boolean
	disabled: boolean
}) {
	return (
		<Select
			name="slotId"
			defaultValue={players.length === 1 ? String(players[0].id) : undefined}
			disabled={disabled}
		>
			<SelectTrigger id={id} className="w-full" aria-invalid={invalid}>
				<SelectValue placeholder="Choose a player" />
			</SelectTrigger>
			<SelectContent>
				{players.map((slot) => (
					<SelectItem key={slot.id} value={String(slot.id)}>
						{slot.playerName}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	)
}
