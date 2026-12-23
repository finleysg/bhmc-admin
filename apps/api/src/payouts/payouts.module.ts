import { Module } from "@nestjs/common"

import { CloseoutModule } from "../closeout"
import { DatabaseModule } from "../database/database.module"
import { EventsModule } from "../events/events.module"
import { MailModule } from "../mail/mail.module"

import { SettingsModule } from "../settings"

import { OwedPayoutsAlertSource } from "./owed-payouts-alert.source"
import { PayoutsController } from "./payouts.controller"
import { PayoutsRepository } from "./payouts.repository"
import { PayoutsService } from "./payouts.service"

@Module({
	imports: [CloseoutModule, DatabaseModule, EventsModule, MailModule, SettingsModule],
	controllers: [PayoutsController],
	providers: [OwedPayoutsAlertSource, PayoutsRepository, PayoutsService],
	exports: [OwedPayoutsAlertSource, PayoutsService],
})
export class PayoutsModule {}
