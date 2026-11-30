"use client"

import type { DamCupResult } from "@repo/domain/types"

import { useFormAction } from "@/components/forms/use-form-action"
import { Alert, AlertDescription } from "@/components/shadcn/alert"
import { Button } from "@/components/shadcn/button"
import { Card, CardContent } from "@/components/shadcn/card"
import { Field, FieldError, FieldLabel } from "@/components/shadcn/field"
import { Input } from "@/components/shadcn/input"
import type { FormState } from "@/lib/form-state"

interface DamCupFormProps {
	result?: DamCupResult
	action: (prev: FormState, formData: FormData) => Promise<FormState>
}

/** A season's Dam Cup score and site. */
export function DamCupForm({ result, action }: DamCupFormProps) {
	const { state, isPending, onSubmit } = useFormAction(action)
	const errors = state.fieldErrors ?? {}
	const formError = state.status === "error" && !state.fieldErrors ? state.message : undefined

	return (
		<Card>
			<CardContent>
				<form onSubmit={onSubmit} noValidate className="space-y-4">
					<div className="grid gap-4 sm:grid-cols-3">
						<Field data-invalid={!!errors.season}>
							<FieldLabel htmlFor="damcup-season">Season</FieldLabel>
							<Input
								id="damcup-season"
								name="season"
								type="number"
								defaultValue={result?.season ?? new Date().getFullYear()}
								aria-invalid={!!errors.season}
								disabled={isPending}
							/>
							<FieldError>{errors.season}</FieldError>
						</Field>
						<Field data-invalid={!!errors.goodGuys}>
							<FieldLabel htmlFor="damcup-good">Good Guys</FieldLabel>
							<Input
								id="damcup-good"
								name="goodGuys"
								type="number"
								step={0.5}
								min={0}
								defaultValue={result?.goodGuys ?? ""}
								aria-invalid={!!errors.goodGuys}
								disabled={isPending}
							/>
							<FieldError>{errors.goodGuys}</FieldError>
						</Field>
						<Field data-invalid={!!errors.badGuys}>
							<FieldLabel htmlFor="damcup-bad">Bad Guys</FieldLabel>
							<Input
								id="damcup-bad"
								name="badGuys"
								type="number"
								step={0.5}
								min={0}
								defaultValue={result?.badGuys ?? ""}
								aria-invalid={!!errors.badGuys}
								disabled={isPending}
							/>
							<FieldError>{errors.badGuys}</FieldError>
						</Field>
					</div>
					<Field data-invalid={!!errors.site}>
						<FieldLabel htmlFor="damcup-site">Site</FieldLabel>
						<Input
							id="damcup-site"
							name="site"
							maxLength={30}
							placeholder="e.g. Bunker Hills GC"
							defaultValue={result?.site ?? ""}
							aria-invalid={!!errors.site}
							disabled={isPending}
						/>
						<FieldError>{errors.site}</FieldError>
					</Field>
					{formError && (
						<Alert variant="destructive">
							<AlertDescription>{formError}</AlertDescription>
						</Alert>
					)}
					<div className="flex justify-end">
						<Button type="submit" disabled={isPending}>
							{isPending ? "Saving..." : result ? "Save" : "Add result"}
						</Button>
					</div>
				</form>
			</CardContent>
		</Card>
	)
}
