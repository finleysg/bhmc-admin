"use client"

import type { TagUsage } from "@repo/domain/types"

import { useFormAction } from "@/components/forms/use-form-action"
import { Alert, AlertDescription } from "@/components/shadcn/alert"
import { Button } from "@/components/shadcn/button"
import { Card, CardContent } from "@/components/shadcn/card"
import { Field, FieldError, FieldLabel } from "@/components/shadcn/field"
import { Input } from "@/components/shadcn/input"
import type { FormState } from "@/lib/form-state"

interface TagFormProps {
	tag?: TagUsage
	action: (prev: FormState, formData: FormData) => Promise<FormState>
}

/** A photo tag's name. */
export function TagForm({ tag, action }: TagFormProps) {
	const { state, isPending, onSubmit } = useFormAction(action)
	const error = state.fieldErrors?.name
	const formError = state.status === "error" && !state.fieldErrors ? state.message : undefined

	return (
		<Card>
			<CardContent>
				<form onSubmit={onSubmit} noValidate className="space-y-4">
					<Field data-invalid={!!error}>
						<FieldLabel htmlFor="tag-name">Name</FieldLabel>
						<Input
							id="tag-name"
							name="name"
							maxLength={40}
							defaultValue={tag?.name ?? ""}
							aria-invalid={!!error}
							disabled={isPending}
						/>
						<FieldError>{error}</FieldError>
					</Field>
					{formError && (
						<Alert variant="destructive">
							<AlertDescription>{formError}</AlertDescription>
						</Alert>
					)}
					<div className="flex justify-end">
						<Button type="submit" disabled={isPending}>
							{isPending ? "Saving..." : tag ? "Rename" : "Add tag"}
						</Button>
					</div>
				</form>
			</CardContent>
		</Card>
	)
}
