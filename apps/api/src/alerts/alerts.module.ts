import { Module } from "@nestjs/common"

import { CloseoutModule, UnclosedAlertSource } from "../closeout"
import { DatabaseModule } from "../database/database.module"
import { MailModule } from "../mail/mail.module"
import { OwedPayoutsAlertSource, PayoutsModule } from "../payouts"
import { PlayAlertSource, ReadinessAlertSource, ReadinessModule } from "../readiness"

import { AlertSubscriptionsRepository } from "./alert-subscriptions.repository"
import { AlertSubscriptionsService } from "./alert-subscriptions.service"
import { AlertsController } from "./alerts.controller"
import { AlertsCron } from "./alerts.cron"
import { AlertsService } from "./alerts.service"
import { ALERT_SOURCES, type AlertSource } from "./alerts.types"

@Module({
	imports: [DatabaseModule, MailModule, ReadinessModule, CloseoutModule, PayoutsModule],
	controllers: [AlertsController],
	providers: [
		AlertSubscriptionsRepository,
		AlertSubscriptionsService,
		AlertsService,
		AlertsCron,
		// Each alert source is added to this list.
		{
			provide: ALERT_SOURCES,
			useFactory: (
				readiness: ReadinessAlertSource,
				play: PlayAlertSource,
				unclosed: UnclosedAlertSource,
				owed: OwedPayoutsAlertSource,
			): AlertSource[] => [readiness, play, unclosed, owed],
			inject: [ReadinessAlertSource, PlayAlertSource, UnclosedAlertSource, OwedPayoutsAlertSource],
		},
	],
	exports: [AlertsService],
})
export class AlertsModule {}
