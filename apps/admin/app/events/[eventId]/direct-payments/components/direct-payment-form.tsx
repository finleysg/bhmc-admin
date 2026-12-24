"use client"

import { DirectPaymentMethods } from "@repo/domain/types"

import { useFormAction } from "@/components/forms/use-form-action"
import { Alert, AlertDescription } from "@/components/shadcn/alert"
import { Button } from "@/components/shadcn/button"
import { Field, FieldError, FieldLabel } from "@/components/shadcn/field"
import { Input } from "@/components/shadcn/input"
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/shadcn/select"
import { Textarea } from "@/components/shadcn/textarea"

import { recordDirectPayment } from "../actions"

/** How it was paid, the amount, who paid, and what it was for, all in the admin's own words. */
export function DirectPaymentForm({ eventId }: { eventId: number }) {
	const { state, isPending, onSubmit } = useFormAction(recordDirectPayment.bind(null, eventId))
	const errors = state.fieldErrors ?? {}
	const formError = state.status === "error" && !state.fieldErrors ? state.message : undefined

	return (
		<form onSubmit={onSubmit} noValidate className="space-y-4">
			<div className="grid gap-4 sm:grid-cols-2">
				<Field data-invalid={!!errors.method}>
					<FieldLabel htmlFor="direct-method">How it was paid</FieldLabel>
					<Select name="method" disabled={isPending}>
						<SelectTrigger id="direct-method" aria-invalid={!!errors.method}>
							<SelectValue placeholder="Choose" />
						</SelectTrigger>
						<SelectContent>
							{DirectPaymentMethods.map((m) => (
								<SelectItem key={m} value={m}>
									{m}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
					<FieldError>{errors.method}</FieldError>
				</Field>
				<Field data-invalid={!!errors.amount}>
					<FieldLabel htmlFor="direct-amount">Amount</FieldLabel>
					<Input
						id="direct-amount"
						name="amount"
						type="number"
						inputMode="decimal"
						step="0.01"
						min="0"
						placeholder="0.00"
						aria-invalid={!!errors.amount}
						disabled={isPending}
					/>
					<FieldError>{errors.amount}</FieldError>
				</Field>
			</div>
			<Field data-invalid={!!errors.paidBy}>
				<FieldLabel htmlFor="direct-paid-by">Who paid</FieldLabel>
				<Input
					id="direct-paid-by"
					name="paidBy"
					maxLength={100}
					aria-invalid={!!errors.paidBy}
					disabled={isPending}
				/>
				<FieldError>{errors.paidBy}</FieldError>
			</Field>
			<Field data-invalid={!!errors.note}>
				<FieldLabel htmlFor="direct-note">What it was for</FieldLabel>
				<Textarea
					id="direct-note"
					name="note"
					maxLength={500}
					placeholder="Whose fees, which ones, and who has the money. e.g. Entry and skins for Pat, Lee and Chris; sent to Sam's own Venmo"
					aria-invalid={!!errors.note}
					disabled={isPending}
				/>
				<FieldError>{errors.note}</FieldError>
			</Field>
			{formError && (
				<Alert variant="destructive">
					<AlertDescription>{formError}</AlertDescription>
				</Alert>
			)}
			<div className="flex justify-end">
				<Button type="submit" disabled={isPending}>
					{isPending ? "Recording..." : "Record payment"}
				</Button>
			</div>
		</form>
	)
}
