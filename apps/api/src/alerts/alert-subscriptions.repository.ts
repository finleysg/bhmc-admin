import { and, eq, exists, inArray, ne, or } from "drizzle-orm"
import type { MySql2Database } from "drizzle-orm/mysql2"

import { Inject, Injectable } from "@nestjs/common"
import { ADMIN_ROLE_GROUPS, ALERT_ROLES, type AlertType } from "@repo/domain/types"

import {
	alertSubscription,
	authGroup,
	authUser,
	authUserGroups,
	DrizzleService,
	toDbString,
} from "../database"

@Injectable()
export class AlertSubscriptionsRepository {
	constructor(@Inject(DrizzleService) private drizzle: DrizzleService) {}

	/**
	 * Email addresses opted in to the alert, while the user is active and still an admin (a
	 * superuser, or a member of a role's group): losing a role ends the emails.
	 */
	async emailsFor(alert: AlertType): Promise<string[]> {
		const db = this.drizzle.db
		const holdsRole = exists(
			db
				.select({ id: authUserGroups.id })
				.from(authUserGroups)
				.innerJoin(authGroup, eq(authGroup.id, authUserGroups.groupId))
				.where(
					and(
						eq(authUserGroups.userId, authUser.id),
						inArray(
							authGroup.name,
							ALERT_ROLES.map((role) => ADMIN_ROLE_GROUPS[role]),
						),
					),
				),
		)
		const rows = await db
			.select({ email: authUser.email })
			.from(alertSubscription)
			.innerJoin(authUser, eq(authUser.id, alertSubscription.userId))
			.where(
				and(
					eq(alertSubscription.alert, alert),
					eq(authUser.isActive, 1),
					ne(authUser.email, ""),
					or(eq(authUser.isSuperuser, 1), holdsRole),
				),
			)
		return rows.map((r) => r.email)
	}

	/** The alerts a user has opted in to. */
	async alertsOf(userId: number, db: MySql2Database = this.drizzle.db): Promise<string[]> {
		const rows = await db
			.select({ alert: alertSubscription.alert })
			.from(alertSubscription)
			.where(eq(alertSubscription.userId, userId))
		return rows.map((r) => r.alert)
	}

	/** Locks the user's row for the rest of `tx`, so two saves by one user run one at a time. */
	async lockUser(tx: MySql2Database, userId: number): Promise<void> {
		await tx.select({ id: authUser.id }).from(authUser).where(eq(authUser.id, userId)).for("update")
	}

	/** Makes `alerts` exactly the ones the user has opted in to. Run it inside a transaction. */
	async replace(tx: MySql2Database, userId: number, alerts: AlertType[]): Promise<void> {
		await tx.delete(alertSubscription).where(eq(alertSubscription.userId, userId))
		if (alerts.length === 0) return
		const subscribedAt = toDbString(new Date())
		await tx
			.insert(alertSubscription)
			.values(alerts.map((alert) => ({ userId, alert, subscribedAt })))
	}
}
