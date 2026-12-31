"use client"

import { useState } from "react"

import { DirectPaymentMethods, type AddPlayersPayment } from "@repo/domain/types"

import { useFormAction } from "@/components/forms/use-form-action"
import { Alert, AlertDescription } from "@/components/shadcn/alert"
import { Button } from "@/components/shadcn/button"
import { Card, CardContent } from "@/components/shadcn/card"
import { Checkbox } from "@/components/shadcn/checkbox"
import { Field, FieldError, FieldLabel } from "@/components/shadcn/field"
import { Input } from "@/components/shadcn/input"
import { RadioGroup, RadioGroupItem } from "@/components/shadcn/radio-group"
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/shadcn/select"
import { Textarea } from "@/components/shadcn/textarea"

import { money } from "../../components/format"
import { addPlayers, type AddPlayersField } from "../actions"

/** A start with room for the players: "holeId:startingOrder", its label, and how many are open. */
export interface OpenStart {
	value: string
	label: string
	open: number
}

/** An event fee, with what each player (by id) pays for it. */
export interface FeeChoice {
	id: number
	name: string
	isRequired: boolean
	/** How many players, in order, one payment of it covers: more than 1 for a team fee. */
	teamSize: number
	amounts: Record<number, number>
}

const PAYMENTS: { value: AddPlayersPayment; label: string; detail: string }[] = [
	{
		value: "request",
		label: "Not paid, email a payment request",
		detail: "The spots are held until it is paid online.",
	},
	{
		value: "paid",
		label: "Already paid",
		detail: "Paid outside the website. The spots are reserved.",
	},
	{
		value: "later",
		label: "Not paid, settle later",
		detail: "The spots are reserved, and check-in shows the fees as not paid.",
	},
	{
		value: "waived",
		label: "Not paid, covered by the club",
		detail: "The fees are waived and the spots are reserved.",
	},
]

/** The start (where players choose one), each player's fees, payment, and notes. */
export function AddPlayersForm({
	eventId,
	canChoose,
	courseName,
	starts,
	players,
	fees,
}: {
	eventId: number
	canChoose: boolean
	courseName: string | null
	starts: OpenStart[]
	players: { id: number; name: string }[]
	fees: FeeChoice[]
}) {
	const [chosen, setChosen] = useState<string[]>(() =>
		players.flatMap((p) => fees.filter((f) => f.isRequired).map((f) => `${p.id}-${f.id}`)),
	)
	const [payment, setPayment] = useState<AddPlayersPayment>("request")
	const { state, error, isPending, onSubmit } = useFormAction(
		addPlayers.bind(null, eventId, canChoose),
	)
	const errors = (state.fieldErrors ?? {}) as Partial<Record<AddPlayersField, string>>
	/** Who pays the fee for the player at an index: the first on their team who has it. */
	const payerOf = (index: number, f: FeeChoice) => {
		const first = index - (index % f.teamSize)
		return players.slice(first, first + f.teamSize).find((p) => chosen.includes(`${p.id}-${f.id}`))
	}
	const total = players.reduce(
		(sum, p, i) =>
			sum +
			fees
				.filter((f) => payerOf(i, f)?.id === p.id)
				.reduce((s, f) => s + (f.amounts[p.id] ?? 0), 0),
		0,
	)
	const noRoom = canChoose && starts.length === 0

	return (
		<Card>
			<CardContent>
				<form onSubmit={onSubmit} noValidate className="space-y-6">
					{players.map((p) => (
						<input key={p.id} type="hidden" name="playerId" value={p.id} />
					))}

					{canChoose && (
						<Field data-invalid={!!errors.start}>
							<FieldLabel htmlFor="add-start">Start on {courseName}</FieldLabel>
							{noRoom ? (
								<p className="text-sm text-muted-foreground">
									No start on {courseName} has room for {players.length}.
								</p>
							) : (
								<Select name="start" disabled={isPending}>
									<SelectTrigger id="add-start" className="w-full" aria-invalid={!!errors.start}>
										<SelectValue placeholder="Choose a start" />
									</SelectTrigger>
									<SelectContent>
										{starts.map((s) => (
											<SelectItem key={s.value} value={s.value}>
												{s.label} ({s.open} open)
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							)}
							<FieldError>{errors.start}</FieldError>
						</Field>
					)}

					{fees.length > 0 && (
						<Field>
							<FieldLabel>Fees</FieldLabel>
							<ul className="divide-y">
								{players.map((p, i) => (
									<li key={p.id} className="space-y-1 py-2 first:pt-0">
										<div className="font-medium">{p.name}</div>
										{fees.map((f) => {
											const key = `${p.id}-${f.id}`
											const payer = payerOf(i, f)
											const covered = payer !== undefined && payer.id !== p.id
											return (
												<Field key={f.id} orientation="horizontal">
													<Checkbox
														id={`fee-${key}`}
														name={`fee-${p.id}`}
														value={String(f.id)}
														checked={!covered && chosen.includes(key)}
														onCheckedChange={(c) =>
															setChosen(
																c === true ? [...chosen, key] : chosen.filter((x) => x !== key),
															)
														}
														disabled={f.isRequired || covered || isPending}
													/>
													{/* A disabled checkbox isn't submitted; required fees are always paid. */}
													{f.isRequired && !covered && (
														<input type="hidden" name={`fee-${p.id}`} value={f.id} />
													)}
													<FieldLabel htmlFor={`fee-${key}`} className="font-normal">
														{f.name} {money(f.amounts[p.id] ?? 0)}
														{covered
															? ` (paid for the team by ${payer.name})`
															: f.isRequired && " (required)"}
													</FieldLabel>
												</Field>
											)
										})}
									</li>
								))}
							</ul>
							<p className="text-sm text-muted-foreground">
								Fees total {money(total)}
								{payment === "request" && ", before the online transaction fee"}.
							</p>
						</Field>
					)}

					<Field data-invalid={!!errors.payment}>
						<FieldLabel id="add-payment">Payment</FieldLabel>
						<RadioGroup
							name="payment"
							aria-labelledby="add-payment"
							value={payment}
							onValueChange={(v) => setPayment(v as AddPlayersPayment)}
							disabled={isPending}
						>
							{PAYMENTS.map((p) => (
								<Field key={p.value} orientation="horizontal">
									<RadioGroupItem id={`add-payment-${p.value}`} value={p.value} />
									<FieldLabel htmlFor={`add-payment-${p.value}`} className="font-normal">
										<span>
											{p.label}
											<span className="block text-muted-foreground">{p.detail}</span>
										</span>
									</FieldLabel>
								</Field>
							))}
						</RadioGroup>
						<FieldError>{errors.payment}</FieldError>
					</Field>
					{payment === "paid" && (
						<Field data-invalid={!!errors.paidBy}>
							<FieldLabel htmlFor="add-paid-by">How it was paid</FieldLabel>
							<Select name="paidBy" disabled={isPending}>
								<SelectTrigger id="add-paid-by" className="w-48" aria-invalid={!!errors.paidBy}>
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
							<FieldError>{errors.paidBy}</FieldError>
						</Field>
					)}
					{payment === "request" && (
						<Field data-invalid={!!errors.expiresHours}>
							<FieldLabel htmlFor="add-expires">Hold the spots for (hours)</FieldLabel>
							<Input
								id="add-expires"
								name="expiresHours"
								type="number"
								min={1}
								max={336}
								defaultValue={24}
								className="w-28"
								aria-invalid={!!errors.expiresHours}
								disabled={isPending}
							/>
							<FieldError>{errors.expiresHours}</FieldError>
						</Field>
					)}

					<Field data-invalid={!!errors.notes}>
						<FieldLabel htmlFor="add-notes">Notes</FieldLabel>
						<Textarea
							id="add-notes"
							name="notes"
							rows={3}
							maxLength={2000}
							aria-invalid={!!errors.notes}
							disabled={isPending}
						/>
						<FieldError>{errors.notes}</FieldError>
					</Field>

					{error && !state.fieldErrors && (
						<Alert variant="destructive">
							<AlertDescription>{error}</AlertDescription>
						</Alert>
					)}
					<Button type="submit" disabled={isPending || noRoom}>
						{isPending
							? "Adding..."
							: `Add ${players.length} player${players.length === 1 ? "" : "s"}`}
					</Button>
				</form>
			</CardContent>
		</Card>
	)
}
