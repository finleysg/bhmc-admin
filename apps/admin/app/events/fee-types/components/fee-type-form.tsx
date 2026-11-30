"use client"

import { FeeRestrictionChoices, type FeeTypeUsage, PayoutTypeChoices } from "@repo/domain/types"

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

import { appliesTo } from "../applies-to"

interface FeeTypeFormProps {
	feeType?: FeeTypeUsage
	action: (prev: FormState, formData: FormData) => Promise<FormState>
}

/** A fee type's name, code, payout, and who can choose it. */
export function FeeTypeForm({ feeType, action }: FeeTypeFormProps) {
	const { state, isPending, onSubmit } = useFormAction(action)
	const errors = state.fieldErrors ?? {}
	const formError = state.status === "error" && !state.fieldErrors ? state.message : undefined

	return (
		<Card>
			<CardContent>
				<form onSubmit={onSubmit} noValidate className="space-y-4">
					<div className="grid gap-4 sm:grid-cols-[3fr_1fr]">
						<Field data-invalid={!!errors.name}>
							<FieldLabel htmlFor="fee-type-name">Name</FieldLabel>
							<Input
								id="fee-type-name"
								name="name"
								maxLength={30}
								defaultValue={feeType?.name ?? ""}
								aria-invalid={!!errors.name}
								disabled={isPending}
							/>
							<FieldError>{errors.name}</FieldError>
						</Field>
						<Field data-invalid={!!errors.code}>
							<FieldLabel htmlFor="fee-type-code">Code</FieldLabel>
							<Input
								id="fee-type-code"
								name="code"
								maxLength={3}
								defaultValue={feeType?.code ?? ""}
								aria-invalid={!!errors.code}
								disabled={isPending}
							/>
							<FieldError>{errors.code}</FieldError>
						</Field>
					</div>
					<div className="grid gap-4 sm:grid-cols-2">
						<Field data-invalid={!!errors.payout}>
							<FieldLabel htmlFor="fee-type-payout">Payout</FieldLabel>
							<Select
								name="payout"
								defaultValue={feeType?.payout ?? PayoutTypeChoices.CREDIT}
								disabled={isPending}
							>
								<SelectTrigger id="fee-type-payout" className="w-full">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{Object.values(PayoutTypeChoices).map((value) => (
										<SelectItem key={value} value={value}>
											{value}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
							<FieldError>{errors.payout}</FieldError>
						</Field>
						<Field data-invalid={!!errors.restriction}>
							<FieldLabel htmlFor="fee-type-restriction">Applies to</FieldLabel>
							<Select
								name="restriction"
								defaultValue={feeType?.restriction ?? FeeRestrictionChoices.NONE}
								disabled={isPending}
							>
								<SelectTrigger id="fee-type-restriction" className="w-full">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{Object.values(FeeRestrictionChoices).map((value) => (
										<SelectItem key={value} value={value}>
											{appliesTo(value)}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
							<FieldDescription>Who can choose this fee.</FieldDescription>
							<FieldError>{errors.restriction}</FieldError>
						</Field>
					</div>
					{formError && (
						<Alert variant="destructive">
							<AlertDescription>{formError}</AlertDescription>
						</Alert>
					)}
					<div className="flex justify-end">
						<Button type="submit" disabled={isPending}>
							{isPending ? "Saving..." : feeType ? "Save" : "Add fee type"}
						</Button>
					</div>
				</form>
			</CardContent>
		</Card>
	)
}
