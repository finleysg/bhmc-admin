"use client"

import { useState, useTransition } from "react"
import { toast } from "sonner"

import { formatCurrency } from "@repo/domain/functions"
import { CheckIcon } from "lucide-react"

import type { CheckInCash, CheckInFee, CheckInPlayer } from "@repo/domain/types"

import { Button } from "@/components/shadcn/button"
import { Checkbox } from "@/components/shadcn/checkbox"
import { Label } from "@/components/shadcn/label"
import type { FormState } from "@/lib/form-state"

import { recordCash, undoCash } from "../actions"

function useAction() {
	const [isPending, startTransition] = useTransition()
	const run = (action: () => Promise<FormState>) =>
		startTransition(async () => {
			const result = await action()
			if (result.status === "success") toast.success(result.message)
			else toast.error(result.message)
		})
	return { isPending, run }
}

/** Cash recorded here, with a two-tap undo for a mistake. */
function Cash({ eventId, cash }: { eventId: number; cash: CheckInCash }) {
	const [confirming, setConfirming] = useState(false)
	const { isPending, run } = useAction()
	return (
		<div className="flex flex-wrap items-center gap-2 text-sm">
			<span>
				{formatCurrency(cash.amount)} cash for {cash.fees.join(" and ")}
			</span>
			{confirming ? (
				<>
					<p className="w-full">
						They stay registered
						{cash.requiredAmount > 0 && ` and still owe ${formatCurrency(cash.requiredAmount)}`}.
						Ask an Event Admin to drop them if they aren&apos;t playing.
					</p>
					<Button
						size="sm"
						variant="destructive"
						disabled={isPending}
						onClick={() => run(() => undoCash(eventId, cash.paymentId))}
					>
						{isPending ? "Undoing..." : `Undo ${formatCurrency(cash.amount)}`}
					</Button>
					<Button size="sm" variant="outline" onClick={() => setConfirming(false)}>
						Keep
					</Button>
				</>
			) : (
				<Button size="sm" variant="ghost" onClick={() => setConfirming(true)}>
					Undo
				</Button>
			)}
		</div>
	)
}

/** A fee with nothing to collect: paid (perhaps by a teammate) or waived. */
function SettledFee({ fee }: { fee: CheckInFee }) {
	const status = fee.state === "waived" ? "Waived" : fee.paidBy ? `Paid by ${fee.paidBy}` : "Paid"
	return (
		<p className="flex items-center gap-3 py-1">
			<CheckIcon className="size-6 text-green-700 dark:text-green-400" aria-hidden />
			<span className="flex flex-1 flex-wrap gap-x-2">
				{fee.name}
				<span className="text-muted-foreground">{formatCurrency(fee.amount)}</span>
				<span className="font-semibold text-green-700 dark:text-green-400">{status}</span>
			</span>
		</p>
	)
}

/** One player's fees: what is paid, what they owe, and the cash they hand over. */
export function PlayerFees({ eventId, player }: { eventId: number; player: CheckInPlayer }) {
	const { isPending, run } = useAction()
	const unpaid = player.fees.filter((f) => f.state !== "paid" && f.state !== "waived")
	const [chosen, setChosen] = useState(
		() => new Set(unpaid.filter((f) => f.state === "owed").map((f) => f.eventFeeId)),
	)
	const paying = unpaid.filter((f) => chosen.has(f.eventFeeId))
	const amount = Math.round(paying.reduce((sum, f) => sum + f.amount, 0) * 100) / 100
	const { slotId } = player

	const toggle = (id: number, on: boolean) => {
		const next = new Set(chosen)
		if (on) next.add(id)
		else next.delete(id)
		setChosen(next)
	}

	if (slotId === null) {
		return (
			<>
				<p className="font-semibold">{player.playerName}</p>
				<p className="text-sm font-medium text-red-600 dark:text-red-400">
					On the tee sheet but not registered, so nothing is paid. Ask an Event Admin to add them.
				</p>
			</>
		)
	}

	return (
		<div className="space-y-2">
			<p className="font-semibold">{player.playerName}</p>
			{player.fees.map((f) => {
				if (!unpaid.includes(f)) return <SettledFee key={f.eventFeeId} fee={f} />
				const id = `fee-${slotId}-${f.eventFeeId}`
				return (
					<div key={f.eventFeeId} className="flex items-center gap-3 py-1">
						<Checkbox
							id={id}
							className="size-6"
							checked={chosen.has(f.eventFeeId)}
							disabled={isPending}
							onCheckedChange={(checked) => toggle(f.eventFeeId, checked === true)}
						/>
						<Label htmlFor={id} className="flex flex-1 flex-wrap gap-x-2 text-base font-normal">
							{f.name}
							<span className="text-muted-foreground">{formatCurrency(f.amount)}</span>
							{f.teammates.length > 0 && (
								<span className="text-muted-foreground">with {f.teammates.join(" and ")}</span>
							)}
							{f.state === "owed" && (
								<span className="font-semibold text-red-600 dark:text-red-400">Not paid</span>
							)}
							{f.state === "started" && (
								<span className="font-semibold text-amber-700 dark:text-amber-400">
									Started online, not paid
								</span>
							)}
						</Label>
					</div>
				)
			})}
			{player.cash.map((c) => (
				<Cash key={c.paymentId} eventId={eventId} cash={c} />
			))}
			{amount > 0 && (
				<Button
					className="w-full sm:w-auto"
					disabled={isPending}
					onClick={() =>
						run(() => recordCash(eventId, slotId, { eventFeeIds: [...chosen], amount }))
					}
				>
					{isPending ? "Recording..." : `Record ${formatCurrency(amount)} cash`}
				</Button>
			)}
		</div>
	)
}
