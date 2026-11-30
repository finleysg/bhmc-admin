"use client"

import { useState } from "react"

import { POLICY_TYPES, type Policy, type PolicyTypeCode } from "@repo/domain/types"

import { ContentEditor } from "@/components/content-editor"
import { useFormAction } from "@/components/forms/use-form-action"
import { Alert, AlertDescription } from "@/components/shadcn/alert"
import { Button } from "@/components/shadcn/button"
import { Card, CardContent } from "@/components/shadcn/card"
import { Field, FieldError, FieldLabel } from "@/components/shadcn/field"
import { Input } from "@/components/shadcn/input"
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/shadcn/select"
import type { FormState } from "@/lib/form-state"

interface PolicyFormProps {
	policy?: Policy
	defaultType?: PolicyTypeCode
	action: (prev: FormState, formData: FormData) => Promise<FormState>
}

/** A policy's tab, title, and text (markdown). */
export function PolicyForm({ policy, defaultType, action }: PolicyFormProps) {
	const [description, setDescription] = useState(policy?.description ?? "")
	const { state, isPending, onSubmit } = useFormAction(action)
	const errors = state.fieldErrors ?? {}
	const formError = state.status === "error" && !state.fieldErrors ? state.message : undefined
	const type =
		policy?.policyType ?? (defaultType && defaultType in POLICY_TYPES ? defaultType : "P")

	return (
		<Card>
			<CardContent>
				<form onSubmit={onSubmit} noValidate className="space-y-6">
					<div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
						<Field data-invalid={!!errors.title}>
							<FieldLabel htmlFor="policy-title">Title</FieldLabel>
							<Input
								id="policy-title"
								name="title"
								maxLength={120}
								defaultValue={policy?.title ?? ""}
								aria-invalid={!!errors.title}
								disabled={isPending}
							/>
							<FieldError>{errors.title}</FieldError>
						</Field>
						<Field data-invalid={!!errors.policyType}>
							<FieldLabel htmlFor="policy-type">Appears under</FieldLabel>
							<Select name="policyType" defaultValue={type} disabled={isPending}>
								<SelectTrigger id="policy-type" className="w-full">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{(Object.entries(POLICY_TYPES) as [PolicyTypeCode, string][]).map(
										([code, label]) => (
											<SelectItem key={code} value={code}>
												{label}
											</SelectItem>
										),
									)}
								</SelectContent>
							</Select>
							<FieldError>{errors.policyType}</FieldError>
						</Field>
					</div>
					<Field data-invalid={!!errors.description}>
						<FieldLabel>Text</FieldLabel>
						<input type="hidden" name="description" value={description} />
						<ContentEditor
							value={description}
							onChange={setDescription}
							disabled={isPending}
							minHeight="300px"
						/>
						<FieldError>{errors.description}</FieldError>
					</Field>
					{formError && (
						<Alert variant="destructive">
							<AlertDescription>{formError}</AlertDescription>
						</Alert>
					)}
					<div className="flex justify-end">
						<Button type="submit" disabled={isPending}>
							{isPending ? "Saving..." : policy ? "Save" : "Add policy"}
						</Button>
					</div>
				</form>
			</CardContent>
		</Card>
	)
}
