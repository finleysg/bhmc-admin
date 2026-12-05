import { Module } from "@nestjs/common"

import { DatabaseModule } from "../database/database.module"
import { GolfgeniusModule } from "../golfgenius/golfgenius.module"

import { CloseoutController } from "./closeout.controller"
import { CloseoutRepository } from "./closeout.repository"
import { CloseoutService } from "./closeout.service"

@Module({
	imports: [DatabaseModule, GolfgeniusModule],
	controllers: [CloseoutController],
	providers: [CloseoutRepository, CloseoutService],
	exports: [CloseoutService],
})
export class CloseoutModule {}
