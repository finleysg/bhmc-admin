import { BadRequestException, Inject, Injectable } from "@nestjs/common"
import type { AlertSubscriptionView, AlertType } from "@repo/domain/types"

import { AuditService, type AuditContext } from "../audit"
import { DrizzleService } from "../database"

import { AlertSubscriptionsRepository } from "./alert-subscriptions.repository"
import { ALERT_DEFINITIONS, ALERT_TYPES } from "./alerts.definitions"

/** Each admin's own choice of alert emails. All are off until the admin opts in. */
@Injectable()
export class AlertSubscriptionsService {
	constructor(
		@Inject(DrizzleService) private readonly drizzle: DrizzleService,
		@Inject(AlertSubscriptionsRepository)
		private readonly repository: AlertSubscriptionsRepository,
		@Inject(AuditService) private readonly audit: AuditService,
	) {}

	/** Every alert, and whether the user has opted in to it. */
	async forUser(userId: number): Promise<AlertSubscriptionView[]> {
		const subscribed = await this.repository.alertsOf(userId)
		return ALERT_TYPES.map((alert) => ({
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
		userId: number,
		alerts: unknown,
		context: AuditContext,
	): Promise<AlertSubscriptionView[]> {
		if (!Array.isArray(alerts) || !alerts.every((a) => ALERT_TYPES.includes(a as AlertType))) {
			throw new BadRequestException(`alerts must be a list of: ${ALERT_TYPES.join(", ")}`)
		}
		const after = ALERT_TYPES.filter((alert) => alerts.includes(alert))

		await this.drizzle.db.transaction(async (tx) => {
			// Lock first: a plain read here is a snapshot and can miss a concurrent change.
			await this.repository.lockUser(tx, userId)
			const stored = await this.repository.alertsOf(userId, tx)
			await this.repository.replace(tx, userId, after)
			await this.audit.record(tx, context, {
				operation: "alert-subscriptions.update",
				entityType: "user",
				entityId: userId,
				before: { alerts: ALERT_TYPES.filter((alert) => stored.includes(alert)) },
				after: { alerts: after },
			})
		})
		return this.forUser(userId)
	}
}
