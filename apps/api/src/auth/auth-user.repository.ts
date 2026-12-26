import { randomBytes } from "crypto"

import { and, eq } from "drizzle-orm"
import type { MySql2Database } from "drizzle-orm/mysql2"

import { Inject, Injectable } from "@nestjs/common"
import type { DjangoUser } from "@repo/domain/types"

import {
	authGroup,
	authtoken,
	authUser,
	authUserGroups,
	AuthUserInsert,
	AuthUserRow,
	DrizzleService,
	player,
	toDbString,
} from "../database"

@Injectable()
export class AuthUserRepository {
	constructor(@Inject(DrizzleService) private drizzle: DrizzleService) {}

	async findById(id: number): Promise<AuthUserRow | null> {
		const [user] = await this.drizzle.db.select().from(authUser).where(eq(authUser.id, id)).limit(1)
		return user ?? null
	}

	async findByUsername(username: string): Promise<AuthUserRow | null> {
		const [user] = await this.drizzle.db
			.select()
			.from(authUser)
			.where(eq(authUser.username, username))
			.limit(1)
		return user ?? null
	}

	async create(data: AuthUserInsert, tx?: MySql2Database): Promise<number> {
		const [result] = await (tx ?? this.drizzle.db).insert(authUser).values(data)
		return Number(result.insertId)
	}

	async update(
		id: number,
		data: Partial<
			Pick<
				AuthUserInsert,
				"firstName" | "lastName" | "email" | "username" | "password" | "isActive" | "lastLogin"
			>
		>,
		tx?: MySql2Database,
	): Promise<void> {
		const db = tx ?? this.drizzle.db
		await db.update(authUser).set(data).where(eq(authUser.id, id))
	}

	/** Users whose email matches (MySQL's collation ignores case), with their password hash. */
	async findLoginsByEmail(email: string): Promise<{ id: number; password: string }[]> {
		return this.drizzle.db
			.select({ id: authUser.id, password: authUser.password })
			.from(authUser)
			.where(eq(authUser.email, email))
			.limit(2)
	}

	/** The user with their groups. */
	async findUser(userId: number): Promise<DjangoUser | null> {
		const [row] = await this.drizzle.db
			.select({
				user: authUser,
				playerId: player.id,
				ghin: player.ghin,
				birthDate: player.birthDate,
			})
			.from(authUser)
			.leftJoin(player, eq(player.userId, authUser.id))
			.where(eq(authUser.id, userId))
			.orderBy(player.id)
			.limit(1)
		if (!row) return null
		const groups = await this.drizzle.db
			.select({ name: authGroup.name })
			.from(authUserGroups)
			.innerJoin(authGroup, eq(authGroup.id, authUserGroups.groupId))
			.where(eq(authUserGroups.userId, userId))
		return {
			id: row.user.id,
			email: row.user.email,
			firstName: row.user.firstName,
			lastName: row.user.lastName,
			isActive: Boolean(row.user.isActive),
			isStaff: Boolean(row.user.isStaff),
			isSuperuser: Boolean(row.user.isSuperuser),
			ghin: row.ghin ?? null,
			birthDate: row.birthDate ?? null,
			playerId: row.playerId ?? 0,
			groups: groups.map((g) => g.name),
		}
	}

	/** The active user behind a sign-in token, or null. */
	async findUserByToken(key: string): Promise<DjangoUser | null> {
		const [row] = await this.drizzle.db
			.select({ userId: authtoken.userId })
			.from(authtoken)
			.innerJoin(authUser, eq(authUser.id, authtoken.userId))
			.where(and(eq(authtoken.key, key), eq(authUser.isActive, 1)))
			.limit(1)
		return row ? this.findUser(row.userId) : null
	}

	/** The user's sign-in token, created if they have none. Every device shares it, as in Django. */
	async getOrCreateToken(userId: number): Promise<string> {
		// The no-op update keeps the existing token, also when two sign-ins race.
		await this.drizzle.db
			.insert(authtoken)
			.values({ key: randomBytes(20).toString("hex"), userId, created: toDbString(new Date()) })
			.onDuplicateKeyUpdate({ set: { userId } })
		const [row] = await this.drizzle.db
			.select({ key: authtoken.key })
			.from(authtoken)
			.where(eq(authtoken.userId, userId))
		return row.key
	}

	async deleteToken(key: string): Promise<void> {
		await this.drizzle.db.delete(authtoken).where(eq(authtoken.key, key))
	}

	/** Signs the user out on every device. */
	async deleteUserToken(userId: number): Promise<void> {
		await this.drizzle.db.delete(authtoken).where(eq(authtoken.userId, userId))
	}
}
