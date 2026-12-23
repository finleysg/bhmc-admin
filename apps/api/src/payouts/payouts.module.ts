import { Module } from "@nestjs/common"

import { CloseoutModule } from "../closeout"
import { DatabaseModule } from "../database/database.module"
import { EventsModule } from "../events/events.module"
import { MailModule } from "../mail/mail.module"

import { PayoutsController } from "./payouts.controller"
import { PayoutsRepository } from "./payouts.repository"
import { PayoutsService } from "./payouts.service"

@Module({
	imports: [CloseoutModule, DatabaseModule, EventsModule, MailModule],
	controllers: [PayoutsController],
	providers: [PayoutsRepository, PayoutsService],
	exports: [PayoutsService],
})
export class PayoutsModule {}
