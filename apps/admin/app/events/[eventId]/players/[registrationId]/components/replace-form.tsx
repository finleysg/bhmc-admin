"use client"

import { useRouter } from "next/navigation"

import type { EventGroupSlot } from "@repo/domain/types"

import { PlayerPicker } from "@/components/forms/player-picker"
import { useFormAction } from "@/components/forms/use-form-action"
import { Alert, AlertDescription } from "@/components/shadcn/alert"
import { Button } from "@/components/shadcn/button"
import { Card, CardContent } from "@/components/shadcn/card"
import { Field, FieldError, FieldLabel } from "@/components/shadcn/field"

import { replacePlayer } from "../actions"

import { SlotSelect } from "./slot-select"

/** Choose the player to replace and their replacement. */
export function ReplaceForm({
	eventId,
	registrationId,
	players,
}: {
	eventId: number
	registrationId: number
	players: EventGroupSlot[]
}) {
	const router = useRouter()
	const { state, error, isPending, onSubmit } = useFormAction(
		replacePlayer.bind(null, eventId, registrationId),
		() => router.push(`/events/${eventId}/players/${registrationId}`),
	)
	const errors = state.fieldErrors ?? {}

	return (
		<Card>
			<CardContent>
				<form onSubmit={onSubmit} noValidate className="space-y-6">
					<Field data-invalid={!!errors.slotId}>
						<FieldLabel htmlFor="replace-slot">Player to replace</FieldLabel>
						<SlotSelect
							id="replace-slot"
							players={players}
							invalid={!!errors.slotId}
							disabled={isPending}
						/>
						<FieldError>{errors.slotId}</FieldError>
					</Field>
					<Field data-invalid={!!errors.playerId}>
						<FieldLabel htmlFor="replace-player">Replacement</FieldLabel>
						<PlayerPicker
							id="replace-player"
							name="playerId"
							invalid={!!errors.playerId}
							disabled={isPending}
						/>
						<FieldError>{errors.playerId}</FieldError>
					</Field>
					{error && !state.fieldErrors && (
						<Alert variant="destructive">
							<AlertDescription>{error}</AlertDescription>
						</Alert>
					)}
					<Button type="submit" disabled={isPending}>
						{isPending ? "Replacing..." : "Replace player"}
					</Button>
				</form>
			</CardContent>
		</Card>
	)
}
