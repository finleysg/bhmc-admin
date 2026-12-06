"use client"

import { useState } from "react"

import { useFormAction } from "@/components/forms/use-form-action"
import { Alert, AlertDescription } from "@/components/shadcn/alert"
import { Button } from "@/components/shadcn/button"
import { Card, CardContent } from "@/components/shadcn/card"
import { Checkbox } from "@/components/shadcn/checkbox"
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
	amounts: Record<number, number>
}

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
	const [collect, setCollect] = useState(true)
	const { state, error, isPending, onSubmit } = useFormAction(
		addPlayers.bind(null, eventId, canChoose),
	)
	const errors = (state.fieldErrors ?? {}) as Partial<Record<AddPlayersField, string>>
	const total = players.reduce(
		(sum, p) =>
			sum +
			fees
				.filter((f) => chosen.includes(`${p.id}-${f.id}`))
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
								{players.map((p) => (
									<li key={p.id} className="space-y-1 py-2 first:pt-0">
										<div className="font-medium">{p.name}</div>
										{fees.map((f) => {
											const key = `${p.id}-${f.id}`
											return (
												<Field key={f.id} orientation="horizontal">
													<Checkbox
														id={`fee-${key}`}
														name={`fee-${p.id}`}
														value={String(f.id)}
														checked={chosen.includes(key)}
														onCheckedChange={(c) =>
															setChosen(
																c === true ? [...chosen, key] : chosen.filter((x) => x !== key),
															)
														}
														disabled={f.isRequired || isPending}
													/>
													{/* A disabled checkbox isn't submitted; required fees are always paid. */}
													{f.isRequired && (
														<input type="hidden" name={`fee-${p.id}`} value={f.id} />
													)}
													<FieldLabel htmlFor={`fee-${key}`} className="font-normal">
														{f.name} {money(f.amounts[p.id] ?? 0)}
														{f.isRequired && " (required)"}
													</FieldLabel>
												</Field>
											)
										})}
									</li>
								))}
							</ul>
							<p className="text-sm text-muted-foreground">
								Fees total {money(total)}, before the online transaction fee.
							</p>
						</Field>
					)}

					<Field orientation="horizontal">
						<Checkbox
							id="add-collect"
							name="collectPayment"
							checked={collect}
							onCheckedChange={(c) => setCollect(c === true)}
							disabled={isPending}
						/>
						<FieldLabel htmlFor="add-collect" className="font-normal">
							Email a payment request (otherwise payment is waived and the spots are reserved)
						</FieldLabel>
					</Field>
					{collect && (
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
