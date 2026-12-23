"use client"

import { useState, useTransition } from "react"
import { toast } from "sonner"

import { Button } from "@/components/shadcn/button"
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/shadcn/dialog"

import { runCloseoutAction, type CloseoutAction } from "../actions"

/** Import Low Scores or Import Champions: runs in one request. */
export function ActionButton({
	eventId,
	action,
	label,
	again,
}: {
	eventId: number
	action: CloseoutAction
	label: string
	again: boolean
}) {
	const [isPending, startTransition] = useTransition()
	return (
		<Button
			size="sm"
			variant={again ? "outline" : "default"}
			disabled={isPending}
			onClick={() =>
				startTransition(async () => {
					const result = await runCloseoutAction(eventId, action)
					if (result.status === "success") toast.success(result.message)
					else toast.error(result.message)
				})
			}
		>
			{isPending ? "Running..." : label}
		</Button>
	)
}

/** Close Event, after confirming: the event's results become final and its payouts confirmed. */
export function CloseEventButton({
	eventId,
	again,
	warnings,
}: {
	eventId: number
	again: boolean
	warnings: string[]
}) {
	const [open, setOpen] = useState(false)
	const [isPending, startTransition] = useTransition()

	const close = () =>
		startTransition(async () => {
			const result = await runCloseoutAction(eventId, "close")
			setOpen(false)
			if (result.status === "success") toast.success(result.message)
			else toast.error(result.message)
		})

	return (
		<>
			<Button size="sm" variant={again ? "outline" : "default"} onClick={() => setOpen(true)}>
				{again ? "Close again" : "Close Event"}
			</Button>
			<Dialog open={open} onOpenChange={setOpen}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>Close the event?</DialogTitle>
						<DialogDescription>
							Close it once the challenge period is over. Its results become final and its pending
							payouts are confirmed, ready to be posted or delivered. Payouts already confirmed or
							paid are left as they are.
						</DialogDescription>
					</DialogHeader>
					{warnings.map((warning) => (
						<p
							key={warning}
							className="rounded-md border-2 border-destructive p-3 text-sm font-medium text-destructive"
						>
							{warning}
						</p>
					))}
					<DialogFooter>
						<Button variant="outline" onClick={() => setOpen(false)}>
							Cancel
						</Button>
						<Button disabled={isPending} onClick={close}>
							{isPending ? "Closing..." : warnings.length ? "Close anyway" : "Close Event"}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</>
	)
}
