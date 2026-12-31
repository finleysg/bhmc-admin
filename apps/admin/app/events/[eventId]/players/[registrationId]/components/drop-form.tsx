"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"

import { RegistrationStatusChoices, type EventGroupSlot } from "@repo/domain/types"

import { useFormAction } from "@/components/forms/use-form-action"
import { Alert, AlertDescription } from "@/components/shadcn/alert"
import { Button } from "@/components/shadcn/button"
import { Card, CardContent } from "@/components/shadcn/card"
import { Checkbox } from "@/components/shadcn/checkbox"
import { Field, FieldError, FieldLabel } from "@/components/shadcn/field"

import { money } from "../../components/format"
import { dropPlayers } from "../actions"

/**
 * Choose the players to drop and which of their Stripe fees to refund (all, to start with). A
 * refund only applies to a player being dropped.
 */
export function DropForm({
	eventId,
	registrationId,
	players,
}: {
	eventId: number
	registrationId: number
	players: EventGroupSlot[]
}) {
	const router = useRouter()
	const [dropping, setDropping] = useState<number[]>([])
	const [kept, setKept] = useState<number[]>([])
	const { state, error, isPending, onSubmit } = useFormAction(
		dropPlayers.bind(null, eventId, registrationId),
		() => {
			const left = players.length - dropping.length
			router.push(`/events/${eventId}/players${left > 0 ? `/${registrationId}` : ""}`)
		},
	)
	const toggle = (list: number[], id: number, on: boolean) =>
		on ? [...list, id] : list.filter((x) => x !== id)
	// Players who haven't paid yet share one payment request, so they are dropped together.
	const unpaid = players
		.filter((s) => s.status !== RegistrationStatusChoices.RESERVED)
		.map((s) => s.id)
	const toggleDrop = (id: number, on: boolean) =>
		(unpaid.includes(id) ? unpaid : [id]).reduce((list, x) => toggle(list, x, on), dropping)

	const refunds = players
		.filter((s) => dropping.includes(s.id))
		.flatMap((s) => s.fees.filter((f) => f.refundable && !kept.includes(f.id)))
	const refundTotal = refunds.reduce((sum, f) => sum + f.amount, 0)
	const slotError = state.fieldErrors?.slotId

	return (
		<Card>
			<CardContent>
				<form onSubmit={onSubmit} noValidate className="space-y-6">
					<Field data-invalid={!!slotError}>
						<ul className="divide-y">
							{players.map((slot) => {
								const on = dropping.includes(slot.id)
								const paid = slot.fees.filter((f) => f.isPaid)
								return (
									<li key={slot.id} className="space-y-2 py-3 first:pt-0 last:pb-0">
										<Field orientation="horizontal">
											<Checkbox
												id={`drop-${slot.id}`}
												name="slotId"
												value={String(slot.id)}
												checked={on}
												onCheckedChange={(c) => setDropping(toggleDrop(slot.id, c === true))}
												disabled={isPending}
											/>
											<FieldLabel htmlFor={`drop-${slot.id}`} className="font-medium">
												{slot.playerName}
											</FieldLabel>
										</Field>
										{slot.status !== RegistrationStatusChoices.RESERVED && (
											<p className="ml-7 text-sm text-muted-foreground">
												Not paid yet, so there is nothing to refund.
												{unpaid.length > 1 && " Dropped together with the others not paid yet."}
											</p>
										)}
										{paid.length > 0 && (
											<ul className="ml-7 space-y-1 text-sm">
												{paid.map((fee) =>
													fee.refundable ? (
														<li key={fee.id}>
															<Field orientation="horizontal">
																<Checkbox
																	id={`refund-${fee.id}`}
																	name="refundFeeId"
																	value={String(fee.id)}
																	checked={on && !kept.includes(fee.id)}
																	onCheckedChange={(c) => setKept(toggle(kept, fee.id, c !== true))}
																	disabled={!on || isPending}
																/>
																<FieldLabel htmlFor={`refund-${fee.id}`} className="font-normal">
																	Refund {fee.feeTypeName} {money(fee.amount)}
																</FieldLabel>
															</Field>
														</li>
													) : (
														<li key={fee.id} className="text-muted-foreground">
															{fee.feeTypeName} {money(fee.amount)}:{" "}
															{fee.amount > 0
																? "paid outside Stripe, settle directly"
																: "nothing to refund"}
														</li>
													),
												)}
											</ul>
										)}
									</li>
								)
							})}
						</ul>
						<FieldError>{slotError}</FieldError>
					</Field>
					{error && !state.fieldErrors && (
						<Alert variant="destructive">
							<AlertDescription>{error}</AlertDescription>
						</Alert>
					)}
					<Button type="submit" variant="destructive" disabled={isPending || dropping.length === 0}>
						{isPending
							? "Dropping..."
							: dropping.length === 0
								? "Drop players"
								: `Drop ${dropping.length} player${dropping.length === 1 ? "" : "s"}` +
									(refundTotal ? `, refund ${money(refundTotal)}` : "")}
					</Button>
				</form>
			</CardContent>
		</Card>
	)
}
