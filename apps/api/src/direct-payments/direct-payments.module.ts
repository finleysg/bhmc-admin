import { Module } from "@nestjs/common"

import { DatabaseModule } from "../database/database.module"
import { EventsModule } from "../events/events.module"

import { DirectPaymentsController } from "./direct-payments.controller"
import { DirectPaymentsRepository } from "./direct-payments.repository"
import { DirectPaymentsService } from "./direct-payments.service"

@Module({
	imports: [DatabaseModule, EventsModule],
	controllers: [DirectPaymentsController],
	providers: [DirectPaymentsRepository, DirectPaymentsService],
	exports: [DirectPaymentsRepository, DirectPaymentsService],
})
export class DirectPaymentsModule {}
