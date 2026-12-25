import { eq } from "drizzle-orm"
import { z } from "zod"

import { Inject, Injectable, Logger } from "@nestjs/common"
import type { DjangoUser } from "@repo/domain/types"

import { type AuthUserRow, DrizzleService, player, toDbString } from "../database"
import { isDuplicateEntryError } from "../database/database-exception.filter"
import { MailService } from "../mail/mail.service"

import { AccountError } from "./account-error"
import {
	accountLinkToken,
	type AccountLinkPurpose,
	decodeUid,
	encodeUid,
	isValidAccountLinkToken,
} from "./account-link"
import { AuthUserRepository } from "./auth-user.repository"
import {
	hashDjangoPassword,
	isOutdatedHash,
	UNMATCHABLE_HASH,
	verifyDjangoPassword,
} from "./django-password"
import { SignInAttempts } from "./sign-in-attempts"

// Passwords are trimmed everywhere, as Django did, so a pasted trailing space never matters.
const newPassword = z.string().trim().min(8, "Use at least 8 characters.").max(128)
// 254 is the longest email auth_user can hold.
const loginSchema = z.object({ email: z.string().trim().max(254), password: z.string().trim() })
const registerSchema = z.object({
	email: z.string().trim().max(150).pipe(z.email("Enter a valid email address.")),
	first_name: z.string().trim().min(1).max(30),
	last_name: z.string().trim().min(1).max(30),
	ghin: z.string().trim().max(8).nullish(),
	password: newPassword,
})
const emailSchema = z.object({ email: z.string().trim() })
const linkSchema = z.object({ uid: z.string(), token: z.string() })
const resetSchema = linkSchema.extend({ new_password: newPassword })
const changeSchema = z.object({ current_password: z.string().trim(), new_password: newPassword })

/**
 * Sign-in and accounts, moved here from Django (Djoser). It works on Django's own tables and
 * password format, so passwords and signed-in browsers carry over, and Django keeps accepting
 * the same tokens while the public site still reads from it (ADR 0009).
 */
@Injectable()
export class AccountsService {
	private readonly logger = new Logger(AccountsService.name)

	constructor(
		@Inject(DrizzleService) private readonly drizzle: DrizzleService,
		@Inject(AuthUserRepository) private readonly users: AuthUserRepository,
		@Inject(SignInAttempts) private readonly attempts: SignInAttempts,
		@Inject(MailService) private readonly mail: MailService,
	) {}

	/** Checks the email and password and returns the user's token. */
	async login(body: unknown, ip: string | undefined): Promise<string> {
		const { email, password } = parse(loginSchema, body)
		if (!this.attempts.reserve(email, ip)) {
			throw new AccountError(
				{ non_field_errors: ["Too many failed sign-ins. Try again in 15 minutes."] },
				429,
			)
		}
		const user = await this.findByEmail(email)
		// Checked even with no user, so the response time doesn't tell whether the email has an account.
		const matches = await verifyDjangoPassword(password, user?.password ?? UNMATCHABLE_HASH)
		if (!user?.isActive || !matches) {
			throw new AccountError({ non_field_errors: ["Unable to log in with provided credentials."] })
		}
		this.attempts.clear(email, ip)

		await this.users.update(user.id, {
			lastLogin: toDbString(new Date()),
			...(isOutdatedHash(user.password) ? { password: await hashDjangoPassword(password) } : {}),
		})
		return this.users.getOrCreateToken(user.id)
	}

	async logout(token: string): Promise<void> {
		await this.users.deleteToken(token)
	}

	/** Creates an inactive user and their player, and emails the link that activates them. */
	async register(body: unknown): Promise<void> {
		const input = parse(registerSchema, body)
		const ghin = input.ghin || null
		const emailTaken = new AccountError({ email: ["user with that email already exists"] })

		if ((await this.users.findLoginsByEmail(input.email)).length > 0) throw emailTaken
		if (ghin) {
			const [taken] = await this.drizzle.db
				.select({ id: player.id })
				.from(player)
				.where(eq(player.ghin, ghin))
				.limit(1)
			if (taken) throw new AccountError({ ghin: ["ghin is already associated with a player"] })
		}

		const password = await hashDjangoPassword(input.password)
		const name = { firstName: input.first_name, lastName: input.last_name, email: input.email }
		try {
			await this.drizzle.db.transaction(async (tx) => {
				const id = await this.users.create(
					{
						...name,
						username: input.email,
						password,
						isActive: 0,
						isStaff: 0,
						isSuperuser: 0,
						dateJoined: toDbString(new Date()),
					},
					tx,
				)
				await tx
					.insert(player)
					.values({ ...name, ghin, tee: "Club", saveLastCard: 1, isMember: 0, userId: id })
				// Inside the transaction: if the email can't be sent, they can sign up again.
				await this.mail.sendAccountActivation(
					input.email,
					linkPath("activate", { id, password, lastLogin: null }),
				)
			})
		} catch (error) {
			if (isDuplicateEntryError(error)) throw emailTaken
			throw error
		}
	}

	async activate(body: unknown): Promise<void> {
		const { uid, token } = parse(linkSchema, body)
		const user = await this.userOfLink("activate", uid, token)
		await this.users.update(user.id, { isActive: 1 })
	}

	/** Emails a reset link if the email has an active account. The caller can't tell whether it did. */
	async requestPasswordReset(body: unknown): Promise<void> {
		const { email } = parse(emailSchema, body)
		const user = await this.findByEmail(email)
		if (!user?.isActive || !user.password || user.password.startsWith("!")) return
		// Not awaited, so the response takes no longer for an email that has an account.
		this.mail
			.sendPasswordReset(user.email, linkPath("reset-password", user))
			.catch((error: unknown) => this.logger.error("Password reset email failed", error))
	}

	async resetPassword(body: unknown, ip: string | undefined): Promise<void> {
		const input = parse(resetSchema, body)
		const user = await this.userOfLink("reset-password", input.uid, input.token)
		await this.users.update(user.id, { password: await hashDjangoPassword(input.new_password) })
		await this.users.deleteUserToken(user.id)
		this.attempts.clear(user.email, ip)
	}

	/** Returns a new token for the caller: the old one, and every other device, is signed out. */
	async changePassword(current: DjangoUser, body: unknown): Promise<string> {
		const input = parse(changeSchema, body)
		const user = await this.users.findById(current.id)
		if (!user || !(await verifyDjangoPassword(input.current_password, user.password))) {
			throw new AccountError({ current_password: ["Invalid password."] })
		}
		await this.users.update(user.id, { password: await hashDjangoPassword(input.new_password) })
		await this.users.deleteUserToken(user.id)
		return this.users.getOrCreateToken(user.id)
	}

	/** The one user with this email; none if several share it, since we can't tell which is meant. */
	private async findByEmail(email: string): Promise<AuthUserRow | null> {
		const logins = await this.users.findLoginsByEmail(email)
		return logins.length === 1 ? this.users.findById(logins[0].id) : null
	}

	private async userOfLink(
		purpose: AccountLinkPurpose,
		uid: string,
		token: string,
	): Promise<AuthUserRow> {
		const id = decodeUid(uid)
		const user = id ? await this.users.findById(id) : null
		if (!user || !isValidAccountLinkToken(purpose, user, token)) {
			throw new AccountError({ token: ["This link is invalid or has expired."] })
		}
		return user
	}
}

/** The public site's page for the link: activate/<uid>/<token> or reset-password/<uid>/<token>. */
function linkPath(
	purpose: AccountLinkPurpose,
	user: Pick<AuthUserRow, "id" | "password" | "lastLogin">,
): string {
	return `${purpose}/${encodeUid(user.id)}/${accountLinkToken(purpose, user)}`
}

function parse<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
	const result = schema.safeParse(body ?? {})
	if (result.success) return result.data
	const errors: Record<string, string[]> = {}
	for (const issue of result.error.issues) {
		;(errors[String(issue.path[0] ?? "non_field_errors")] ??= []).push(issue.message)
	}
	throw new AccountError(errors)
}
