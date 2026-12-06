"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"

import type { EventGroupSlot } from "@repo/domain/types"

import { useFormAction } from "@/components/forms/use-form-action"
import { Alert, AlertDescription } from "@/components/shadcn/alert"
import { Button } from "@/components/shadcn/button"
import { Card, CardContent } from "@/components/shadcn/card"
import { Checkbox } from "@/components/shadcn/checkbox"
import { Field, FieldError, FieldLabel } from "@/components/shadcn/field"
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/shadcn/select"

import { movePlayers, type PlayerActionState } from "../actions"

/** A start on the course with open slots: "holeId:startingOrder", its label, and how many are open. */
export interface OpenStart {
	value: string
	label: string
	open: number
}

/** Choose the players to move (all, to start with) and a start with room for them. */
export function MoveForm({
	eventId,
	registrationId,
	players,
	courseName,
	starts,
}: {
	eventId: number
	registrationId: number
	players: EventGroupSlot[]
	courseName: string
	starts: OpenStart[]
}) {
	const router = useRouter()
	const [moving, setMoving] = useState(players.map((s) => s.id))
	const [start, setStart] = useState<string>()
	const { state, error, isPending, onSubmit } = useFormAction<PlayerActionState>(
		movePlayers.bind(null, eventId, registrationId),
		(result) =>
			router.push(`/events/${eventId}/players/${result.registrationId ?? registrationId}`),
	)
	const errors = state.fieldErrors ?? {}
	const fits = starts.filter((s) => s.open >= moving.length)
	const chosen = fits.some((s) => s.value === start) ? start : undefined

	return (
		<Card>
			<CardContent>
				<form onSubmit={onSubmit} noValidate className="space-y-6">
					<Field data-invalid={!!errors.slotId}>
						<FieldLabel>Players</FieldLabel>
						{players.map((slot) => (
							<Field key={slot.id} orientation="horizontal">
								<Checkbox
									id={`move-${slot.id}`}
									name="slotId"
									value={String(slot.id)}
									checked={moving.includes(slot.id)}
									onCheckedChange={(c) =>
										setMoving(
											c === true ? [...moving, slot.id] : moving.filter((id) => id !== slot.id),
										)
									}
									disabled={isPending}
								/>
								<FieldLabel htmlFor={`move-${slot.id}`} className="font-normal">
									{slot.playerName}
								</FieldLabel>
							</Field>
						))}
						<FieldError>{errors.slotId}</FieldError>
					</Field>
					<Field data-invalid={!!errors.start}>
						<FieldLabel htmlFor="move-start">Start on {courseName}</FieldLabel>
						{fits.length === 0 ? (
							<p className="text-sm text-muted-foreground">
								No start on {courseName} has room for {moving.length}.
							</p>
						) : (
							<Select name="start" value={chosen ?? ""} onValueChange={setStart}>
								<SelectTrigger id="move-start" className="w-full" aria-invalid={!!errors.start}>
									<SelectValue placeholder="Choose a start" />
								</SelectTrigger>
								<SelectContent>
									{fits.map((s) => (
										<SelectItem key={s.value} value={s.value}>
											{s.label} ({s.open} open)
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						)}
						<FieldError>{errors.start}</FieldError>
					</Field>
					{error && !state.fieldErrors && (
						<Alert variant="destructive">
							<AlertDescription>{error}</AlertDescription>
						</Alert>
					)}
					<Button type="submit" disabled={isPending || moving.length === 0 || !chosen}>
						{isPending
							? "Moving..."
							: `Move ${moving.length} player${moving.length === 1 ? "" : "s"}`}
					</Button>
				</form>
			</CardContent>
		</Card>
	)
}
