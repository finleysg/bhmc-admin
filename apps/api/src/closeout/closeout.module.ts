import { Module } from "@nestjs/common"

import { DatabaseModule } from "../database/database.module"
import { GolfgeniusModule } from "../golfgenius/golfgenius.module"
import { SettingsModule } from "../settings"

import { CloseoutController } from "./closeout.controller"
import { CloseoutRepository } from "./closeout.repository"
import { CloseoutService } from "./closeout.service"
import { UnclosedAlertSource } from "./unclosed-alert.source"

@Module({
	imports: [DatabaseModule, GolfgeniusModule, SettingsModule],
	controllers: [CloseoutController],
	providers: [CloseoutRepository, CloseoutService, UnclosedAlertSource],
	exports: [CloseoutService, UnclosedAlertSource],
})
export class CloseoutModule {}
