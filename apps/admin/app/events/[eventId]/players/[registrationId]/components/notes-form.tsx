"use client"

import { useFormAction } from "@/components/forms/use-form-action"
import { Alert, AlertDescription } from "@/components/shadcn/alert"
import { Button } from "@/components/shadcn/button"
import { Field, FieldError, FieldLabel } from "@/components/shadcn/field"
import { Textarea } from "@/components/shadcn/textarea"

import { updateNotes } from "../actions"

/** The group's notes (special requests and the like); saving blank notes clears them. */
export function NotesForm({
	eventId,
	registrationId,
	notes,
}: {
	eventId: number
	registrationId: number
	notes: string | null
}) {
	const { state, error, isPending, onSubmit } = useFormAction(
		updateNotes.bind(null, eventId, registrationId),
	)
	const fieldError = state.fieldErrors?.notes

	return (
		<form onSubmit={onSubmit} noValidate className="space-y-3">
			<Field data-invalid={!!fieldError}>
				<FieldLabel htmlFor="group-notes">Notes</FieldLabel>
				<Textarea
					id="group-notes"
					name="notes"
					defaultValue={notes ?? ""}
					rows={3}
					maxLength={2000}
					aria-invalid={!!fieldError}
					disabled={isPending}
				/>
				<FieldError>{fieldError}</FieldError>
			</Field>
			{error && !state.fieldErrors && (
				<Alert variant="destructive">
					<AlertDescription>{error}</AlertDescription>
				</Alert>
			)}
			<Button type="submit" size="sm" disabled={isPending}>
				{isPending ? "Saving..." : "Save notes"}
			</Button>
		</form>
	)
}
