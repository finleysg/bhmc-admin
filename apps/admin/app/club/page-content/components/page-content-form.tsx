"use client"

import { useState } from "react"

import type { PageContent } from "@repo/domain/types"

import { ContentEditor } from "@/components/content-editor"
import { useFormAction } from "@/components/forms/use-form-action"
import { Alert, AlertDescription } from "@/components/shadcn/alert"
import { Button } from "@/components/shadcn/button"
import { Card, CardContent } from "@/components/shadcn/card"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/shadcn/field"
import { Input } from "@/components/shadcn/input"
import type { FormState } from "@/lib/form-state"

interface PageContentFormProps {
	pageContent: PageContent
	action: (prev: FormState, formData: FormData) => Promise<FormState>
}

/** A page content's title and text (markdown). Its key is fixed. */
export function PageContentForm({ pageContent, action }: PageContentFormProps) {
	const [content, setContent] = useState(pageContent.content)
	const { state, isPending, onSubmit } = useFormAction(action)
	const errors = state.fieldErrors ?? {}
	const formError = state.status === "error" && !state.fieldErrors ? state.message : undefined

	return (
		<Card>
			<CardContent>
				<form onSubmit={onSubmit} noValidate className="space-y-6">
					<Field data-invalid={!!errors.title}>
						<FieldLabel htmlFor="page-content-title">Title</FieldLabel>
						<Input
							id="page-content-title"
							name="title"
							maxLength={120}
							defaultValue={pageContent.title ?? ""}
							aria-invalid={!!errors.title}
							disabled={isPending}
						/>
						<FieldDescription>Leave blank for no heading.</FieldDescription>
						<FieldError>{errors.title}</FieldError>
					</Field>
					<Field data-invalid={!!errors.content}>
						<FieldLabel>Content</FieldLabel>
						<input type="hidden" name="content" value={content} />
						<ContentEditor
							value={content}
							onChange={setContent}
							disabled={isPending}
							minHeight="300px"
						/>
						<FieldError>{errors.content}</FieldError>
					</Field>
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
