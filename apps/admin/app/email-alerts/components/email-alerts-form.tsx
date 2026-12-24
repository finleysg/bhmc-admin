"use client"

import { startTransition, useActionState } from "react"
import { toast } from "sonner"

import type { AlertSubscriptionView } from "@repo/domain/types"

import { Alert, AlertDescription } from "@/components/shadcn/alert"
import { Button } from "@/components/shadcn/button"
import { Card, CardContent, CardFooter } from "@/components/shadcn/card"
import { Checkbox } from "@/components/shadcn/checkbox"
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/shadcn/field"
import type { FormState } from "@/lib/form-state"

import { updateEmailAlerts } from "../actions"

export function EmailAlertsForm({ alerts }: { alerts: AlertSubscriptionView[] }) {
	const [state, formAction, isPending] = useActionState(
		async (prev: FormState, formData: FormData) => {
			const result = await updateEmailAlerts(prev, formData)
			if (result.status === "success") toast.success(result.message)
			return result
		},
		{ status: "idle" },
	)

	return (
		<Card>
			<form
				// onSubmit rather than action: an action-prop submission resets the form (ADR 0005).
				onSubmit={(e) => {
					e.preventDefault()
					const formData = new FormData(e.currentTarget)
					startTransition(() => formAction(formData))
				}}
				className="space-y-6"
			>
				<CardContent className="space-y-4">
					{state.status === "error" && (
						<Alert variant="destructive">
							<AlertDescription>{state.message}</AlertDescription>
						</Alert>
					)}
					<fieldset disabled={isPending} className="space-y-4">
						<legend className="sr-only">Email alerts</legend>
						{alerts.map(({ alert, label, description, subscribed }) => (
							<Field key={alert} orientation="horizontal">
								<Checkbox
									id={`alert-${alert}`}
									name="alerts"
									value={alert}
									defaultChecked={subscribed}
								/>
								<FieldContent>
									<FieldLabel htmlFor={`alert-${alert}`}>{label}</FieldLabel>
									<FieldDescription>{description}</FieldDescription>
								</FieldContent>
							</Field>
						))}
					</fieldset>
				</CardContent>
				<CardFooter className="justify-end">
					<Button type="submit" disabled={isPending}>
						{isPending ? "Saving..." : "Save"}
					</Button>
				</CardFooter>
			</form>
		</Card>
	)
}
