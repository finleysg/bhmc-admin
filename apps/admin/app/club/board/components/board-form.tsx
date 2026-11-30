"use client"

import type { BoardMember } from "@repo/domain/types"

import { PlayerPicker } from "@/components/forms/player-picker"
import { useFormAction } from "@/components/forms/use-form-action"
import { Alert, AlertDescription } from "@/components/shadcn/alert"
import { Button } from "@/components/shadcn/button"
import { Card, CardContent } from "@/components/shadcn/card"
import { Field, FieldError, FieldLabel } from "@/components/shadcn/field"
import { Input } from "@/components/shadcn/input"
import type { FormState } from "@/lib/form-state"

interface BoardFormProps {
	member?: BoardMember
	action: (prev: FormState, formData: FormData) => Promise<FormState>
}

/** A board member's player, role, and term. */
export function BoardForm({ member, action }: BoardFormProps) {
	const { state, isPending, onSubmit } = useFormAction(action)
	const errors = state.fieldErrors ?? {}
	const formError = state.status === "error" && !state.fieldErrors ? state.message : undefined

	return (
		<Card>
			<CardContent>
				<form onSubmit={onSubmit} noValidate className="space-y-4">
					<Field data-invalid={!!errors.playerId}>
						<FieldLabel htmlFor="board-player">Player</FieldLabel>
						<PlayerPicker
							id="board-player"
							name="playerId"
							defaultPlayer={member?.player}
							disabled={isPending}
							invalid={!!errors.playerId}
						/>
						<FieldError>{errors.playerId}</FieldError>
					</Field>
					<div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
						<Field data-invalid={!!errors.role}>
							<FieldLabel htmlFor="board-role">Role</FieldLabel>
							<Input
								id="board-role"
								name="role"
								maxLength={40}
								placeholder="e.g. Treasurer"
								defaultValue={member?.role ?? ""}
								aria-invalid={!!errors.role}
								disabled={isPending}
							/>
							<FieldError>{errors.role}</FieldError>
						</Field>
						<Field data-invalid={!!errors.termExpires}>
							<FieldLabel htmlFor="board-term">Term through</FieldLabel>
							<Input
								id="board-term"
								name="termExpires"
								type="number"
								defaultValue={member?.termExpires ?? new Date().getFullYear() + 2}
								aria-invalid={!!errors.termExpires}
								disabled={isPending}
							/>
							<FieldError>{errors.termExpires}</FieldError>
						</Field>
					</div>
					{formError && (
						<Alert variant="destructive">
							<AlertDescription>{formError}</AlertDescription>
						</Alert>
					)}
					<div className="flex justify-end">
						<Button type="submit" disabled={isPending}>
							{isPending ? "Saving..." : member ? "Save" : "Add board member"}
						</Button>
					</div>
				</form>
			</CardContent>
		</Card>
	)
}
