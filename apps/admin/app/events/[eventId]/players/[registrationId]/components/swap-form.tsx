"use client"

import { useRouter } from "next/navigation"

import type { EventGroupSlot, EventPlayerRow } from "@repo/domain/types"

import { useFormAction } from "@/components/forms/use-form-action"
import { Alert, AlertDescription } from "@/components/shadcn/alert"
import { Button } from "@/components/shadcn/button"
import { Card, CardContent } from "@/components/shadcn/card"
import { Field, FieldError, FieldLabel } from "@/components/shadcn/field"
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/shadcn/select"

import { startLabel } from "../../components/format"
import { swapPlayers } from "../actions"

import { SlotSelect } from "./slot-select"

/** Choose a player of this group and a player of another group (found by the search) to swap. */
export function SwapForm({
	eventId,
	registrationId,
	players,
	others,
}: {
	eventId: number
	registrationId: number
	players: EventGroupSlot[]
	others: EventPlayerRow[]
}) {
	const router = useRouter()
	const { state, error, isPending, onSubmit } = useFormAction(
		swapPlayers.bind(null, eventId, registrationId),
		() => router.push(`/events/${eventId}/players/${registrationId}`),
	)
	const errors = state.fieldErrors ?? {}

	return (
		<Card>
			<CardContent>
				<form onSubmit={onSubmit} noValidate className="space-y-6">
					<Field data-invalid={!!errors.slotId}>
						<FieldLabel htmlFor="swap-slot">From this group</FieldLabel>
						<SlotSelect
							id="swap-slot"
							players={players}
							invalid={!!errors.slotId}
							disabled={isPending}
						/>
						<FieldError>{errors.slotId}</FieldError>
					</Field>
					<Field data-invalid={!!errors.otherSlotId}>
						<FieldLabel htmlFor="swap-other">Swap with</FieldLabel>
						{others.length === 0 ? (
							<p className="text-sm text-muted-foreground">
								No player in another group matches. Search again.
							</p>
						) : (
							<Select
								name="otherSlotId"
								defaultValue={others.length === 1 ? String(others[0].slotId) : undefined}
								disabled={isPending}
							>
								<SelectTrigger
									id="swap-other"
									className="w-full"
									aria-invalid={!!errors.otherSlotId}
								>
									<SelectValue placeholder="Choose a player" />
								</SelectTrigger>
								<SelectContent>
									{others.map((p) => (
										<SelectItem key={p.slotId} value={String(p.slotId)}>
											{p.playerName} ({startLabel(p.courseName, p.start)})
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						)}
						<FieldError>{errors.otherSlotId}</FieldError>
					</Field>
					{error && !state.fieldErrors && (
						<Alert variant="destructive">
							<AlertDescription>{error}</AlertDescription>
						</Alert>
					)}
					<Button type="submit" disabled={isPending || others.length === 0}>
						{isPending ? "Swapping..." : "Swap players"}
					</Button>
				</form>
			</CardContent>
		</Card>
	)
}
