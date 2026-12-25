import { and, eq, gt, isNull } from "drizzle-orm"
import type { MySql2Database } from "drizzle-orm/mysql2"

import { Inject, Injectable } from "@nestjs/common"

import { DrizzleService, oauthAuthorizationCode, oauthClient, oauthToken } from "../database"
import { toDbString } from "../database/utils"

export type OAuthClientRow = typeof oauthClient.$inferSelect
export type OAuthCodeRow = typeof oauthAuthorizationCode.$inferSelect
export type OAuthTokenRow = typeof oauthToken.$inferSelect

export interface NewToken {
	accessTokenHash: string
	refreshTokenHash: string
	clientPk: number
	userId: number
	familyId: string
	resource: string
	accessExpiresAt: Date
	refreshExpiresAt: Date
}

@Injectable()
export class OAuthRepository {
	constructor(@Inject(DrizzleService) private readonly drizzle: DrizzleService) {}

	private get db() {
		return this.drizzle.db
	}

	async createClient(clientId: string, clientName: string, redirectUris: string[]): Promise<void> {
		await this.db
			.insert(oauthClient)
			.values({ clientId, clientName, redirectUris, createdAt: toDbString(new Date()) })
	}

	async findClient(clientId: string): Promise<OAuthClientRow | null> {
		const [row] = await this.db
			.select()
			.from(oauthClient)
			.where(eq(oauthClient.clientId, clientId))
			.limit(1)
		return row ?? null
	}

	async createCode(values: {
		codeHash: string
		clientPk: number
		userId: number
		codeChallenge: string
		redirectUri: string
		resource: string
		expiresAt: Date
	}): Promise<void> {
		await this.db
			.insert(oauthAuthorizationCode)
			.values({ ...values, expiresAt: toDbString(values.expiresAt) })
	}

	/**
	 * Marks an unexpired, unused code used and returns it, or null. The conditional update
	 * makes the code single-use even when two exchanges race.
	 */
	async consumeCode(codeHash: string): Promise<OAuthCodeRow | null> {
		const now = toDbString(new Date())
		const [result] = await this.db
			.update(oauthAuthorizationCode)
			.set({ usedAt: now })
			.where(
				and(
					eq(oauthAuthorizationCode.codeHash, codeHash),
					isNull(oauthAuthorizationCode.usedAt),
					gt(oauthAuthorizationCode.expiresAt, now),
				),
			)
		if (result.affectedRows !== 1) return null
		const [row] = await this.db
			.select()
			.from(oauthAuthorizationCode)
			.where(eq(oauthAuthorizationCode.codeHash, codeHash))
			.limit(1)
		return row ?? null
	}

	async createToken(token: NewToken, db: MySql2Database = this.db): Promise<void> {
		await db.insert(oauthToken).values({
			...token,
			accessExpiresAt: toDbString(token.accessExpiresAt),
			refreshExpiresAt: toDbString(token.refreshExpiresAt),
			createdAt: toDbString(new Date()),
		})
	}

	/** An unexpired, unrevoked token by its access token hash; records the use. */
	async useAccessToken(accessTokenHash: string): Promise<OAuthTokenRow | null> {
		const now = toDbString(new Date())
		const [row] = await this.db
			.select()
			.from(oauthToken)
			.where(
				and(
					eq(oauthToken.accessTokenHash, accessTokenHash),
					isNull(oauthToken.revokedAt),
					gt(oauthToken.accessExpiresAt, now),
				),
			)
			.limit(1)
		if (!row) return null
		await this.db.update(oauthToken).set({ lastUsedAt: now }).where(eq(oauthToken.id, row.id))
		return row
	}

	async findByRefreshHash(refreshTokenHash: string): Promise<OAuthTokenRow | null> {
		const [row] = await this.db
			.select()
			.from(oauthToken)
			.where(eq(oauthToken.refreshTokenHash, refreshTokenHash))
			.limit(1)
		return row ?? null
	}

	async findByAccessHash(accessTokenHash: string): Promise<OAuthTokenRow | null> {
		const [row] = await this.db
			.select()
			.from(oauthToken)
			.where(eq(oauthToken.accessTokenHash, accessTokenHash))
			.limit(1)
		return row ?? null
	}

	/**
	 * Rotates a refresh token: revokes token `id` and inserts `next` in its family, or, if
	 * `id` is already revoked (a replayed refresh token), revokes the whole family instead.
	 * Both run under a lock on the family's rows, the same lock `revokeFamily` takes, so a
	 * replay waits for an in-flight rotation and its revocation covers the pair it issued.
	 */
	async rotate(id: number, familyId: string, next: NewToken): Promise<"rotated" | "reused"> {
		return this.db.transaction(async (tx) => {
			const family = await this.lockFamily(tx, familyId)
			if (family.find((t) => t.id === id)?.revokedAt !== null) {
				await this.revokeLocked(tx, familyId)
				return "reused"
			}
			await tx
				.update(oauthToken)
				.set({ revokedAt: toDbString(new Date()) })
				.where(eq(oauthToken.id, id))
			await this.createToken(next, tx)
			return "rotated"
		})
	}

	async revokeFamily(familyId: string): Promise<void> {
		await this.db.transaction(async (tx) => {
			await this.lockFamily(tx, familyId)
			await this.revokeLocked(tx, familyId)
		})
	}

	/** Locks every token of the family (and the index gap, so none can be added) for `tx`. */
	private lockFamily(tx: MySql2Database, familyId: string) {
		return tx
			.select({ id: oauthToken.id, revokedAt: oauthToken.revokedAt })
			.from(oauthToken)
			.where(eq(oauthToken.familyId, familyId))
			.for("update")
	}

	private async revokeLocked(tx: MySql2Database, familyId: string): Promise<void> {
		await tx
			.update(oauthToken)
			.set({ revokedAt: toDbString(new Date()) })
			.where(and(eq(oauthToken.familyId, familyId), isNull(oauthToken.revokedAt)))
	}
}
