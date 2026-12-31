"use client"

import { useEffect, useState } from "react"

import type { RegistrationMode } from "@/lib/registration/types"

interface RegistrationCountdownProps {
	expires: string
	onExpired: () => void
}

/** What to tell a member whose time ran out: signing up, or adding players to their group. */
export function expiredMessage(mode: RegistrationMode): string {
	return mode === "edit"
		? "Time ran out, so the players you added were removed. Please try again."
		: "Registration expired. Please try again."
}

function parseUtc(timestamp: string): number {
	// Django may omit the Z suffix — ensure it's parsed as UTC
	const utc = timestamp.endsWith("Z") || timestamp.includes("+") ? timestamp : `${timestamp}Z`
	return new Date(utc).getTime()
}

export function RegistrationCountdown({ expires, onExpired }: RegistrationCountdownProps) {
	const [remaining, setRemaining] = useState(() => {
		const diff = parseUtc(expires) - Date.now()
		return Math.max(0, Math.floor(diff / 1000))
	})

	useEffect(() => {
		const interval = setInterval(() => {
			const diff = parseUtc(expires) - Date.now()
			const secs = Math.max(0, Math.floor(diff / 1000))
			setRemaining(secs)
			if (secs <= 0) {
				clearInterval(interval)
			}
		}, 1000)
		return () => clearInterval(interval)
	}, [expires])

	useEffect(() => {
		if (remaining <= 0) {
			onExpired()
		}
	}, [remaining, onExpired])

	const minutes = Math.floor(remaining / 60)
	const seconds = remaining % 60

	return (
		<p className="text-sm">
			Time remaining to complete registration:{" "}
			<span className={`font-bold ${minutes > 0 ? "" : "text-destructive"}`}>
				{minutes}:{seconds.toString().padStart(2, "0")}
			</span>
		</p>
	)
}
