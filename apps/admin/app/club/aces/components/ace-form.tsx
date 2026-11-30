"use client"

import type { Ace } from "@repo/domain/types"

import { PlayerPicker } from "@/components/forms/player-picker"
import { useFormAction } from "@/components/forms/use-form-action"
import { Alert, AlertDescription } from "@/components/shadcn/alert"
import { Button } from "@/components/shadcn/button"
import { Card, CardContent } from "@/components/shadcn/card"
import { Field, FieldError, FieldLabel } from "@/components/shadcn/field"
import { Input } from "@/components/shadcn/input"
import type { FormState } from "@/lib/form-state"

interface AceFormProps {
	ace?: Ace
	action: (prev: FormState, formData: FormData) => Promise<FormState>
}

/** An ace's player, season, date, and hole. Used by the new page and the detail page. */
export function AceForm({ ace, action }: AceFormProps) {
	const { state, isPending, onSubmit } = useFormAction(action)
	const errors = state.fieldErrors ?? {}
	const formError = state.status === "error" && !state.fieldErrors ? state.message : undefined

	return (
		<Card>
			<CardContent>
				<form onSubmit={onSubmit} noValidate className="space-y-4">
					<Field data-invalid={!!errors.playerId}>
						<FieldLabel htmlFor="ace-player">Player</FieldLabel>
						<PlayerPicker
							id="ace-player"
							name="playerId"
							defaultPlayer={ace?.player}
							disabled={isPending}
							invalid={!!errors.playerId}
						/>
						<FieldError>{errors.playerId}</FieldError>
					</Field>
					<div className="grid gap-4 sm:grid-cols-2">
						<Field data-invalid={!!errors.season}>
							<FieldLabel htmlFor="ace-season">Season</FieldLabel>
							<Input
								id="ace-season"
								name="season"
								type="number"
								defaultValue={ace?.season ?? new Date().getFullYear()}
								aria-invalid={!!errors.season}
								disabled={isPending}
							/>
							<FieldError>{errors.season}</FieldError>
						</Field>
						<Field data-invalid={!!errors.shotDate}>
							<FieldLabel htmlFor="ace-date">Date</FieldLabel>
							<Input
								id="ace-date"
								name="shotDate"
								type="date"
								defaultValue={ace?.shotDate ?? ""}
								aria-invalid={!!errors.shotDate}
								disabled={isPending}
							/>
							<FieldError>{errors.shotDate}</FieldError>
						</Field>
					</div>
					<Field data-invalid={!!errors.holeName}>
						<FieldLabel htmlFor="ace-hole">Hole</FieldLabel>
						<Input
							id="ace-hole"
							name="holeName"
							maxLength={30}
							placeholder="e.g. East 7"
							defaultValue={ace?.holeName ?? ""}
							aria-invalid={!!errors.holeName}
							disabled={isPending}
						/>
						<FieldError>{errors.holeName}</FieldError>
					</Field>
					{formError && (
						<Alert variant="destructive">
							<AlertDescription>{formError}</AlertDescription>
						</Alert>
					)}
					<div className="flex justify-end">
						<Button type="submit" disabled={isPending}>
							{isPending ? "Saving..." : ace ? "Save" : "Add ace"}
						</Button>
					</div>
				</form>
			</CardContent>
		</Card>
	)
}
