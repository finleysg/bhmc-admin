import { Injectable } from "@nestjs/common"

const MAX_ATTEMPTS = 5
const WINDOW_MS = 15 * 60_000

/** Limits password guesses per email, in memory (assumes one API instance). */
@Injectable()
export class SignInAttempts {
	private readonly attempts = new Map<string, { count: number; resetAt: number }>()

	/**
	 * Counts an attempt for the email, or returns false once MAX_ATTEMPTS are recorded in the
	 * window. A correct password clears the count, so only failed (and still in-flight) attempts
	 * accumulate. Synchronous, so concurrent attempts are counted: call it before the first await.
	 */
	reserve(email: string): boolean {
		const key = keyOf(email)
		const now = Date.now()
		const entry = this.attempts.get(key)
		if (!entry || entry.resetAt <= now) {
			this.attempts.set(key, { count: 1, resetAt: now + WINDOW_MS })
			return true
		}
		if (entry.count >= MAX_ATTEMPTS) return false
		entry.count++
		return true
	}

	clear(email: string): void {
		this.attempts.delete(keyOf(email))
	}
}

const keyOf = (email: string) => email.trim().toLowerCase()
