"use client"

import { useState, useTransition } from "react"
import { toast } from "sonner"

import { formatCurrency } from "@repo/domain/functions"
import type { PayoutGroup, PayoutMethod } from "@repo/domain/types"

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
import { useAuth } from "@/lib/auth-context"
import type { FormState } from "@/lib/form-state"

import { reversePayouts, settlePayouts } from "../actions"

/** A dialog whose action runs once at a time and closes when it is done. */
function useDialogAction(action: () => Promise<FormState>) {
	const [open, setOpen] = useState(false)
	const [isPending, startTransition] = useTransition()
	const run = () =>
		startTransition(async () => {
			const result = await action()
			if (result.status === "success") toast.success(result.message)
			else toast.error(result.message)
			setOpen(false)
		})
	return { open, setOpen, isPending, run }
}

export function SettleButton({ eventId, group }: { eventId: number; group: PayoutGroup }) {
	const { open, setOpen, isPending, run } = useDialogAction(() =>
		settlePayouts(eventId, group.method),
	)
	const credit = group.method === "Credit"
	const players = group.players.filter((p) => p.status === "Confirmed").length
	const label = credit ? "Mark posted" : "Mark delivered"

	return (
		<>
			<Button size="sm" onClick={() => setOpen(true)}>
				{label}
			</Button>
			<Dialog open={open} onOpenChange={setOpen}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>
							{credit
								? `Has ${formatCurrency(group.readyTotal)} of credit been posted?`
								: `Has ${formatCurrency(group.readyTotal)} in cash been delivered?`}
						</DialogTitle>
						<DialogDescription>
							{credit
								? "Mark it only once the pro shop has entered it in their system."
								: "Mark it only once the envelopes are at the pro shop."}{" "}
							{players === 1 ? "The player is" : `All ${players} players are`} emailed right away,
							and this can&apos;t be undone.
						</DialogDescription>
					</DialogHeader>
					<DialogFooter>
						<Button variant="outline" onClick={() => setOpen(false)}>
							Cancel
						</Button>
						<Button disabled={isPending} onClick={run}>
							{isPending ? "Saving..." : label}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</>
	)
}

/** Undoes a mistake. Shown to superusers only, and the API enforces it. */
export function ReverseButton({ eventId, method }: { eventId: number; method: PayoutMethod }) {
	const { user } = useAuth()
	const [reason, setReason] = useState("")
	const { open, setOpen, isPending, run } = useDialogAction(() =>
		reversePayouts(eventId, method, reason),
	)
	if (!user?.isSuperuser) return null

	return (
		<>
			<Button size="sm" variant="outline" onClick={() => setOpen(true)}>
				Reverse
			</Button>
			<Dialog open={open} onOpenChange={setOpen}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>Reverse the {method.toLowerCase()} payouts?</DialogTitle>
						<DialogDescription>
							They return to Confirmed, so they can be marked again and results can be imported over
							them. Players were already emailed and are not told. Your reason is kept in the audit
							history.
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-2">
						<Label htmlFor="reason">Reason</Label>
						<Textarea
							id="reason"
							value={reason}
							maxLength={500}
							onChange={(e) => setReason(e.target.value)}
						/>
					</div>
					<DialogFooter>
						<Button variant="outline" onClick={() => setOpen(false)}>
							Cancel
						</Button>
						<Button
							variant="destructive"
							disabled={isPending || reason.trim().length < 5}
							onClick={run}
						>
							{isPending ? "Reversing..." : "Reverse"}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</>
	)
}
