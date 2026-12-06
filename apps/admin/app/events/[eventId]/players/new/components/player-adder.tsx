"use client"

import { useRouter } from "next/navigation"
import { useTransition } from "react"

import { PlayerPicker } from "@/components/forms/player-picker"
import { Button } from "@/components/shadcn/button"
import { Field, FieldLabel } from "@/components/shadcn/field"

/** Adds a player to the URL's list of players to add. */
export function PlayerAdder({
	playerIds,
	courseId,
	base,
}: {
	playerIds: number[]
	courseId?: number
	base: string
}) {
	const router = useRouter()
	const [isPending, startTransition] = useTransition()

	return (
		<form
			// The picker keeps its choice in a hidden input; a new key clears it after each add.
			key={playerIds.join(",")}
			onSubmit={(e) => {
				e.preventDefault()
				const id = Number(new FormData(e.currentTarget).get("playerId"))
				if (!id || playerIds.includes(id)) return
				const search = new URLSearchParams({ players: [...playerIds, id].join(",") })
				if (courseId) search.set("course", String(courseId))
				startTransition(() => router.push(`${base}/new?${search}`))
			}}
			className="flex items-end gap-2"
		>
			<Field className="flex-1">
				<FieldLabel htmlFor="add-player">Add a player</FieldLabel>
				<PlayerPicker id="add-player" name="playerId" disabled={isPending} />
			</Field>
			<Button type="submit" variant="outline" disabled={isPending}>
				Add
			</Button>
		</form>
	)
}
