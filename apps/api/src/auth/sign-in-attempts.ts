import { Injectable } from "@nestjs/common"

const MAX_ATTEMPTS = 5
const WINDOW_MS = 15 * 60_000

/**
 * Limits password guesses per email and visitor IP, in memory (assumes one API instance). The IP
 * is part of the key so that nobody else's failures can keep a member from signing in.
 */
@Injectable()
export class SignInAttempts {
	/** Oldest first: every entry lives for the same time and is added at the end. */
	private readonly attempts = new Map<string, { count: number; resetAt: number }>()

	/**
	 * Counts an attempt, or returns false once MAX_ATTEMPTS are recorded in the window. A correct
	 * password clears the count, so only failed (and still in-flight) attempts accumulate.
	 * Synchronous, so concurrent attempts are counted: call it before the first await.
	 */
	reserve(email: string, ip: string | undefined): boolean {
		const now = Date.now()
		this.removeExpired(now)
		const key = keyOf(email, ip)
		const entry = this.attempts.get(key)
		if (!entry) {
			this.attempts.set(key, { count: 1, resetAt: now + WINDOW_MS })
			return true
		}
		if (entry.count >= MAX_ATTEMPTS) return false
		entry.count++
		return true
	}

	clear(email: string, ip: string | undefined): void {
		this.attempts.delete(keyOf(email, ip))
	}

	private removeExpired(now: number): void {
		for (const [key, { resetAt }] of this.attempts) {
			if (resetAt > now) return
			this.attempts.delete(key)
		}
	}
}

const keyOf = (email: string, ip = "") => `${ip} ${email.trim().toLowerCase()}`
