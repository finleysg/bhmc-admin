import { BadRequestException, Inject, Injectable } from "@nestjs/common"
import { hasAdminRole } from "@repo/domain/functions"
import {
	ALERT_ROLE,
	type AlertSubscriptionView,
	type AlertType,
	type DjangoUser,
} from "@repo/domain/types"

import { AuditService, type AuditContext } from "../audit"
import { DrizzleService } from "../database"

import { AlertSubscriptionsRepository } from "./alert-subscriptions.repository"
import { ALERT_DEFINITIONS, ALERT_TYPES } from "./alerts.definitions"

/** The alerts for the user's roles; all of them for a superuser. */
const alertsFor = (user: DjangoUser): AlertType[] =>
	ALERT_TYPES.filter((alert) => hasAdminRole(user, [ALERT_ROLE[alert]]))

/** Each admin's own choice of alert emails. All are off until the admin opts in. */
@Injectable()
export class AlertSubscriptionsService {
	constructor(
		@Inject(DrizzleService) private readonly drizzle: DrizzleService,
		@Inject(AlertSubscriptionsRepository)
		private readonly repository: AlertSubscriptionsRepository,
		@Inject(AuditService) private readonly audit: AuditService,
	) {}

	/** Each alert for the user's roles, and whether they have opted in to it. */
	async forUser(user: DjangoUser): Promise<AlertSubscriptionView[]> {
		const subscribed = await this.repository.alertsOf(user.id)
		return alertsFor(user).map((alert) => ({
			alert,
			label: ALERT_DEFINITIONS[alert].label,
			description: ALERT_DEFINITIONS[alert].description,
			subscribed: subscribed.includes(alert),
		}))
	}

	/**
	 * Makes `alerts` exactly the ones the user gets. The change and its audit entry are written
	 * in one transaction.
	 */
	async update(
		user: DjangoUser,
		alerts: unknown,
		context: AuditContext,
	): Promise<AlertSubscriptionView[]> {
		const allowed = alertsFor(user)
		if (!Array.isArray(alerts) || !alerts.every((a) => allowed.includes(a as AlertType))) {
			throw new BadRequestException(`alerts must be a list of: ${allowed.join(", ")}`)
		}
		const after = allowed.filter((alert) => alerts.includes(alert))

		await this.drizzle.db.transaction(async (tx) => {
			// Lock first: a plain read here is a snapshot and can miss a concurrent change.
			await this.repository.lockUser(tx, user.id)
			const stored = await this.repository.alertsOf(user.id, tx)
			await this.repository.replace(tx, user.id, after)
			await this.audit.record(tx, context, {
				operation: "alert-subscriptions.update",
				entityType: "user",
				entityId: user.id,
				before: { alerts: ALERT_TYPES.filter((alert) => stored.includes(alert)) },
				after: { alerts: after },
			})
		})
		return this.forUser(user)
	}
}
