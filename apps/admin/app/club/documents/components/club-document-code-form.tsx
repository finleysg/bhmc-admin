"use client"

import type { ClubDocumentCode } from "@repo/domain/types"

import { useFormAction } from "@/components/forms/use-form-action"
import { Alert, AlertDescription } from "@/components/shadcn/alert"
import { Button } from "@/components/shadcn/button"
import { Card, CardContent } from "@/components/shadcn/card"
import { Field, FieldError, FieldLabel } from "@/components/shadcn/field"
import { Input } from "@/components/shadcn/input"
import type { FormState } from "@/lib/form-state"

interface ClubDocumentCodeFormProps {
	code: ClubDocumentCode
	action: (prev: FormState, formData: FormData) => Promise<FormState>
}

/** A club document code's name and location. The code itself is fixed. */
export function ClubDocumentCodeForm({ code, action }: ClubDocumentCodeFormProps) {
	const { state, isPending, onSubmit } = useFormAction(action)
	const errors = state.fieldErrors ?? {}
	const formError = state.status === "error" && !state.fieldErrors ? state.message : undefined

	return (
		<Card>
			<CardContent>
				<form onSubmit={onSubmit} noValidate className="space-y-4">
					<div className="grid gap-4 sm:grid-cols-2">
						<Field data-invalid={!!errors.displayName}>
							<FieldLabel htmlFor="code-name">Name</FieldLabel>
							<Input
								id="code-name"
								name="displayName"
								maxLength={100}
								defaultValue={code.displayName}
								aria-invalid={!!errors.displayName}
								disabled={isPending}
							/>
							<FieldError>{errors.displayName}</FieldError>
						</Field>
						<Field data-invalid={!!errors.location}>
							<FieldLabel htmlFor="code-location">Location</FieldLabel>
							<Input
								id="code-location"
								name="location"
								maxLength={50}
								defaultValue={code.location}
								aria-invalid={!!errors.location}
								disabled={isPending}
							/>
							<FieldError>{errors.location}</FieldError>
						</Field>
					</div>
					{formError && (
						<Alert variant="destructive">
							<AlertDescription>{formError}</AlertDescription>
						</Alert>
					)}
					<div className="flex justify-end">
						<Button type="submit" disabled={isPending}>
							{isPending ? "Saving..." : "Save"}
						</Button>
					</div>
				</form>
			</CardContent>
		</Card>
	)
}
