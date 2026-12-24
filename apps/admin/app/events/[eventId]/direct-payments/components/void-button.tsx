"use client"

import { useState } from "react"

import { formatCurrency } from "@repo/domain/functions"
import type { DirectPayment } from "@repo/domain/types"

import { useFormAction } from "@/components/forms/use-form-action"
import { Alert, AlertDescription } from "@/components/shadcn/alert"
import { Button } from "@/components/shadcn/button"
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/shadcn/dialog"
import { Label } from "@/components/shadcn/label"
import { Textarea } from "@/components/shadcn/textarea"

import { voidDirectPayment } from "../actions"

/** Voids an entry recorded by mistake, with a reason. It stays on the list. */
export function VoidButton({ eventId, entry }: { eventId: number; entry: DirectPayment }) {
	const [open, setOpen] = useState(false)
	const { error, isPending, onSubmit } = useFormAction(
		voidDirectPayment.bind(null, eventId, entry.id),
		() => setOpen(false),
	)
	const reasonId = `void-reason-${entry.id}`

	return (
		<>
			<Button size="sm" variant="outline" onClick={() => setOpen(true)}>
				Void
			</Button>
			<Dialog open={open} onOpenChange={setOpen}>
				<DialogContent>
					<form onSubmit={onSubmit} className="space-y-4">
						<DialogHeader>
							<DialogTitle>
								Void {formatCurrency(entry.amount)} from {entry.paidBy}?
							</DialogTitle>
							<DialogDescription>
								It stays on the list, marked voided, and no longer counts in the finance report.
							</DialogDescription>
						</DialogHeader>
						<div className="space-y-2">
							<Label htmlFor={reasonId}>Reason</Label>
							<Textarea id={reasonId} name="reason" maxLength={500} disabled={isPending} />
						</div>
						{error && (
							<Alert variant="destructive">
								<AlertDescription>{error}</AlertDescription>
							</Alert>
						)}
						<DialogFooter>
							<Button type="submit" variant="destructive" disabled={isPending}>
								{isPending ? "Voiding..." : "Void"}
							</Button>
						</DialogFooter>
					</form>
				</DialogContent>
			</Dialog>
		</>
	)
}
