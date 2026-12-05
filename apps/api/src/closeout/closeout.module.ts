import { Module } from "@nestjs/common"

import { DatabaseModule } from "../database/database.module"
import { GolfgeniusModule } from "../golfgenius/golfgenius.module"
import { LibraryModule } from "../library"
import { SettingsModule } from "../settings"

import { CloseoutController } from "./closeout.controller"
import { CloseoutRepository } from "./closeout.repository"
import { CloseoutService } from "./closeout.service"
import { ResultsPdfService } from "./results-pdf.service"
import { UnclosedAlertSource } from "./unclosed-alert.source"

@Module({
	imports: [DatabaseModule, GolfgeniusModule, LibraryModule, SettingsModule],
	controllers: [CloseoutController],
	providers: [CloseoutRepository, CloseoutService, ResultsPdfService, UnclosedAlertSource],
	exports: [CloseoutService, ResultsPdfService, UnclosedAlertSource],
})
export class CloseoutModule {}
