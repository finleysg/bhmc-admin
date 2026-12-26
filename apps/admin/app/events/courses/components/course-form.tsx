"use client"

import type { CourseRecord } from "@repo/domain/types"

import { useFormAction } from "@/components/forms/use-form-action"
import { Alert, AlertDescription } from "@/components/shadcn/alert"
import { Button } from "@/components/shadcn/button"
import { Card, CardContent } from "@/components/shadcn/card"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/shadcn/field"
import { Input } from "@/components/shadcn/input"
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/shadcn/select"
import type { FormState } from "@/lib/form-state"

import { ColorField } from "./color-field"

interface CourseFormProps {
	course?: CourseRecord
	action: (prev: FormState, formData: FormData) => Promise<FormState>
}

/** A course's name, size, and color, and the colors of its tees. */
export function CourseForm({ course, action }: CourseFormProps) {
	const { state, isPending, onSubmit } = useFormAction(action)
	const errors: Record<string, string | undefined> = state.fieldErrors ?? {}
	const formError = state.status === "error" && !state.fieldErrors ? state.message : undefined

	return (
		<Card>
			<CardContent>
				<form onSubmit={onSubmit} noValidate className="space-y-4">
					<Field data-invalid={!!errors.name}>
						<FieldLabel htmlFor="course-name">Name</FieldLabel>
						<Input
							id="course-name"
							name="name"
							maxLength={100}
							defaultValue={course?.name ?? ""}
							aria-invalid={!!errors.name}
							disabled={isPending}
						/>
						<FieldDescription>
							Use the course&apos;s name in Golf Genius. Syncing an event finds the course by it.
						</FieldDescription>
						<FieldError>{errors.name}</FieldError>
					</Field>
					<div className="grid gap-4 sm:grid-cols-2">
						<Field data-invalid={!!errors.numberOfHoles}>
							<FieldLabel htmlFor="course-holes">Holes</FieldLabel>
							<Select
								name="numberOfHoles"
								defaultValue={String(course?.numberOfHoles ?? 9)}
								disabled={isPending}
							>
								<SelectTrigger id="course-holes" className="w-full">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="9">9</SelectItem>
									<SelectItem value="18">18</SelectItem>
								</SelectContent>
							</Select>
							<FieldError>{errors.numberOfHoles}</FieldError>
						</Field>
						<ColorField
							name="color"
							label="Course color"
							defaultValue={course?.color ?? null}
							error={errors.color}
							disabled={isPending}
						/>
						{course?.tees.map((tee) => (
							<ColorField
								key={tee.id}
								name={`tee-${tee.id}`}
								label={`${tee.name} tee color`}
								defaultValue={tee.color}
								error={errors[`tee-${tee.id}`]}
								disabled={isPending}
							/>
						))}
					</div>
					{formError && (
						<Alert variant="destructive">
							<AlertDescription>{formError}</AlertDescription>
						</Alert>
					)}
					<div className="flex justify-end">
						<Button type="submit" disabled={isPending}>
							{isPending ? "Saving..." : course ? "Save" : "Add course"}
						</Button>
					</div>
				</form>
			</CardContent>
		</Card>
	)
}
