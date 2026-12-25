import { Inject, Injectable } from "@nestjs/common"
import { DjangoUser } from "@repo/domain/types"

import { toDbString } from "../database"

import { AuthUserRepository } from "./auth-user.repository"

/** Users from Django's auth tables. The name goes with Django (docs/django-retirement-plan.md). */
@Injectable()
export class DjangoAuthService {
	constructor(
		@Inject(AuthUserRepository) private readonly authUserRepository: AuthUserRepository,
	) {}

	/** The active user behind a sign-in token, or null if the token isn't valid. */
	async validateToken(token: string): Promise<DjangoUser | null> {
		return this.authUserRepository.findUserByToken(token)
	}

	async findById(id: number): Promise<DjangoUser | null> {
		const row = await this.authUserRepository.findById(id)
		if (!row) return null

		return {
			id: row.id,
			email: row.email,
			firstName: row.firstName,
			lastName: row.lastName,
			isActive: Boolean(row.isActive),
			isStaff: Boolean(row.isStaff),
			isSuperuser: Boolean(row.isSuperuser),
			ghin: null,
			birthDate: null,
			playerId: 0,
			groups: [],
		}
	}

	async getOrCreateSystemUser(username: string): Promise<number> {
		const existing = await this.authUserRepository.findByUsername(username)
		if (existing) return existing.id

		const now = toDbString(new Date())
		return this.authUserRepository.create({
			username,
			email: `${username.replace("_", "@")}.local`,
			password: "",
			firstName: username
				.split("_")
				.map((s) => s.charAt(0).toUpperCase() + s.slice(1))
				.join(" "),
			lastName: "System",
			isActive: 0,
			isStaff: 0,
			isSuperuser: 0,
			dateJoined: now,
		})
	}
}
