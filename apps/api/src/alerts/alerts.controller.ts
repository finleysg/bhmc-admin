import { Body, Controller, Get, Inject, Put, Req } from "@nestjs/common"
import { ALERT_ROLES, type AlertSubscriptionView } from "@repo/domain/types"

import { Audit, type AuditContext } from "../audit"
import { type AuthenticatedRequest, Roles } from "../auth"

import { AlertSubscriptionsService } from "./alert-subscriptions.service"
import { AlertsService } from "./alerts.service"
import type { AlertDigest } from "./alerts.types"

@Controller("alerts")
@Roles("event-admin", "club-admin")
export class AlertsController {
	constructor(
		@Inject(AlertsService) private readonly alerts: AlertsService,
		@Inject(AlertSubscriptionsService) private readonly subscriptions: AlertSubscriptionsService,
	) {}

	/** What today's 7am alert run would send, without sending anything. */
	@Get("preview")
	async preview(): Promise<AlertDigest[]> {
		return this.alerts.plan(new Date())
	}

	/** The alerts for the signed-in admin's roles, and whether they have opted in to each. */
	@Get("subscriptions")
	@Roles(...ALERT_ROLES)
	async mine(@Req() req: AuthenticatedRequest): Promise<AlertSubscriptionView[]> {
		return this.subscriptions.forUser(req.user)
	}

	/** Sets which alerts the signed-in admin gets: `{ alerts }` lists all of them. */
	@Put("subscriptions")
	@Roles(...ALERT_ROLES)
	async updateMine(
		@Req() req: AuthenticatedRequest,
		@Body() body: { alerts?: unknown },
		@Audit() audit: AuditContext,
	): Promise<AlertSubscriptionView[]> {
		return this.subscriptions.update(req.user, body?.alerts, audit)
	}
}
