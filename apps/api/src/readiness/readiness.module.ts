import { Module } from "@nestjs/common"

import { DatabaseModule } from "../database/database.module"
import { GolfgeniusModule } from "../golfgenius/golfgenius.module"
import { SettingsModule } from "../settings"

import { PlayAlertSource } from "./play-alert.source"
import { PlayRepository } from "./play.repository"
import { PreparationService } from "./preparation.service"
import { ReadinessAlertSource } from "./readiness-alert.source"
import { ReadinessController } from "./readiness.controller"
import { ReadinessRepository } from "./readiness.repository"
import { ReadinessService } from "./readiness.service"

@Module({
	imports: [DatabaseModule, SettingsModule, GolfgeniusModule],
	controllers: [ReadinessController],
	providers: [
		ReadinessRepository,
		ReadinessService,
		ReadinessAlertSource,
		PlayRepository,
		PreparationService,
		PlayAlertSource,
	],
	exports: [ReadinessService, ReadinessAlertSource, PreparationService, PlayAlertSource],
})
export class ReadinessModule {}
