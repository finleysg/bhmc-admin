import { Module } from "@nestjs/common"

import { DatabaseModule } from "../database/database.module"
import { PublicSiteModule } from "../public-site"

import { AcesController, BoardMembersController, DamCupController } from "./records.controller"
import { RecordsRepository } from "./records.repository"
import { RecordsService } from "./records.service"

@Module({
	imports: [DatabaseModule, PublicSiteModule],
	controllers: [AcesController, BoardMembersController, DamCupController],
	providers: [RecordsRepository, RecordsService],
	exports: [RecordsService],
})
export class RecordsModule {}
