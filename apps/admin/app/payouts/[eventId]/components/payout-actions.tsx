"use client"

import { useState, useTransition } from "react"
import { toast } from "sonner"

import { formatCurrency } from "@repo/domain/functions"
import type { PayoutGroup, PayoutMethod } from "@repo/domain/types"

import { Checkbox } from "@/components/shadcn/checkbox"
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
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/shadcn/select"
import { Textarea } from "@/components/shadcn/textarea"
import { useAuth } from "@/lib/auth-context"
import type { FormState } from "@/lib/form-state"

import { reversePayouts, settlePayouts, snoozePayouts } from "../actions"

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
	const { user } = useAuth()
	const [notify, setNotify] = useState(true)
	const { open, setOpen, isPending, run } = useDialogAction(() =>
		settlePayouts(eventId, group.method, notify),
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
							{!notify
								? "No one is emailed, and this can't be undone."
								: `${players === 1 ? "The player is" : `All ${players} players are`} emailed right away, and this can't be undone.`}
						</DialogDescription>
					</DialogHeader>
					{user?.isSuperuser && (
						<div className="flex items-center gap-2">
							<Checkbox
								id={`quiet-${group.method}`}
								checked={!notify}
								onCheckedChange={(checked) => setNotify(checked !== true)}
							/>
							<Label htmlFor={`quiet-${group.method}`}>
								Don&apos;t email the players (for old payouts)
							</Label>
						</div>
					)}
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

const SNOOZE_DAYS = [1, 3, 7, 14, 30]

/** "Not yet": puts off the reminder emails for everyone who gets them. */
export function SnoozeButton({ eventId, method }: { eventId: number; method: PayoutMethod }) {
	const [days, setDays] = useState("7")
	const { open, setOpen, isPending, run } = useDialogAction(() =>
		snoozePayouts(eventId, method, Number(days)),
	)
	return (
		<>
			<Button size="sm" variant="outline" onClick={() => setOpen(true)}>
				Remind later
			</Button>
			<Dialog open={open} onOpenChange={setOpen}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>Remind later about the {method.toLowerCase()} payouts?</DialogTitle>
						<DialogDescription>
							Reminder emails stop for everyone who gets them, then start again if these payouts
							still aren&apos;t marked.
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-2">
						<Label htmlFor="snooze-days">Remind in</Label>
						<Select value={days} onValueChange={setDays}>
							<SelectTrigger id="snooze-days" className="w-32">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{SNOOZE_DAYS.map((d) => (
									<SelectItem key={d} value={String(d)}>
										{d} day{d === 1 ? "" : "s"}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>
					<DialogFooter>
						<Button variant="outline" onClick={() => setOpen(false)}>
							Cancel
						</Button>
						<Button disabled={isPending} onClick={run}>
							{isPending ? "Saving..." : "Remind later"}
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
