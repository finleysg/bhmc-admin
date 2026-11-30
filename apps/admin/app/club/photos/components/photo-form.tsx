"use client"

import { useState } from "react"

import type { Choice, Photo } from "@repo/domain/types"

import { TagSelector } from "@/components/forms/tag-selector"
import { useFormAction } from "@/components/forms/use-form-action"
import { Alert, AlertDescription } from "@/components/shadcn/alert"
import { Button } from "@/components/shadcn/button"
import { Card, CardContent } from "@/components/shadcn/card"
import { Field, FieldError, FieldLabel, FieldLegend, FieldSet } from "@/components/shadcn/field"
import { Input } from "@/components/shadcn/input"
import type { FormState } from "@/lib/form-state"

interface PhotoFormProps {
	photo: Photo
	tags: Choice[]
	action: (prev: FormState, formData: FormData) => Promise<FormState>
}

/** A photo's caption, season, and tags. */
export function PhotoForm({ photo, tags, action }: PhotoFormProps) {
	const [selected, setSelected] = useState(photo.tags.map((t) => t.tag))
	const { state, isPending, onSubmit } = useFormAction(action)
	const errors = state.fieldErrors ?? {}
	const formError = state.status === "error" && !state.fieldErrors ? state.message : undefined

	return (
		<Card>
			<CardContent>
				<form onSubmit={onSubmit} noValidate className="space-y-4">
					<div className="grid gap-4 sm:grid-cols-[3fr_1fr]">
						<Field data-invalid={!!errors.caption}>
							<FieldLabel htmlFor="photo-caption">Caption</FieldLabel>
							<Input
								id="photo-caption"
								name="caption"
								maxLength={240}
								defaultValue={photo.caption ?? ""}
								aria-invalid={!!errors.caption}
								disabled={isPending}
							/>
							<FieldError>{errors.caption}</FieldError>
						</Field>
						<Field data-invalid={!!errors.year}>
							<FieldLabel htmlFor="photo-year">Season</FieldLabel>
							<Input
								id="photo-year"
								name="year"
								type="number"
								defaultValue={photo.year}
								aria-invalid={!!errors.year}
								disabled={isPending}
							/>
							<FieldError>{errors.year}</FieldError>
						</Field>
					</div>
					<FieldSet data-invalid={!!errors.tags}>
						<FieldLegend variant="label">Tags</FieldLegend>
						{selected.map((name) => (
							<input key={name} type="hidden" name="tags" value={name} />
						))}
						<TagSelector
							value={selected}
							onChange={setSelected}
							allTags={tags}
							disabled={isPending}
							label="Photo tags"
						/>
						<FieldError>{errors.tags}</FieldError>
					</FieldSet>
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
