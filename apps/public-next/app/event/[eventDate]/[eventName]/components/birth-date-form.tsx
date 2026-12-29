"use client"

import { type FormEvent, useState } from "react"

import { isValidBirthDate } from "@repo/domain/functions"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useAuth } from "@/lib/auth-context"
import { useMyPlayer, useUpdateMyPlayer } from "@/lib/hooks/use-my-player"

interface BirthDateFormProps {
	onSaved: () => void
	onCancel: () => void
}

/** Asks for the birth date that season sign-up requires and saves it to the member's profile. */
export function BirthDateForm({ onSaved, onCancel }: BirthDateFormProps) {
	const { refreshUser } = useAuth()
	const { data: player } = useMyPlayer()
	const { mutateAsync: updatePlayer } = useUpdateMyPlayer()
	const [error, setError] = useState<string | null>(null)
	const [isSaving, setIsSaving] = useState(false)

	const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
		e.preventDefault()
		if (!player) return
		const birthDate = new FormData(e.currentTarget).get("birth_date") as string
		if (!isValidBirthDate(birthDate, new Date())) {
			setError("Enter your birth date, including the four-digit year.")
			return
		}
		setError(null)
		setIsSaving(true)
		try {
			await updatePlayer({
				first_name: player.first_name,
				last_name: player.last_name,
				email: player.email,
				ghin: player.ghin ?? "",
				phone_number: player.phone_number ?? "",
				birth_date: birthDate,
			})
			// Age-based fees are worked out from the signed-in user's birth date.
			await refreshUser()
			onSaved()
		} catch {
			setError("We couldn't save your birth date. Please try again.")
			setIsSaving(false)
		}
	}

	return (
		<Card className="max-w-lg">
			<form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-6">
				<CardHeader>
					<CardTitle className="text-lg">Birth Date Required</CardTitle>
				</CardHeader>
				<CardContent className="space-y-4">
					<p className="text-sm">
						We need a valid birth date on your player profile before you can register for the
						season.
					</p>
					<div className="space-y-2">
						<Label htmlFor="birth_date">Birth Date</Label>
						<Input
							id="birth_date"
							name="birth_date"
							type="date"
							autoComplete="bday"
							aria-invalid={!!error}
							aria-describedby={error ? "birth_date-error" : undefined}
							className="w-48 dark:[color-scheme:dark]"
						/>
						{error && (
							<p
								id="birth_date-error"
								role="alert"
								className="text-xs text-destructive dark:text-red-400"
							>
								{error}
							</p>
						)}
					</div>
				</CardContent>
				<CardFooter className="justify-end gap-2">
					<Button type="button" variant="outline" onClick={onCancel} disabled={isSaving}>
						Cancel
					</Button>
					<Button type="submit" disabled={!player || isSaving}>
						{isSaving ? "Saving..." : "Save and Continue"}
					</Button>
				</CardFooter>
			</form>
		</Card>
	)
}
