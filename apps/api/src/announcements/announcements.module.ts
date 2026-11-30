import { Module } from "@nestjs/common"

import { DatabaseModule } from "../database/database.module"
import { PublicSiteModule } from "../public-site"

import { AnnouncementsController } from "./announcements.controller"
import { AnnouncementsRepository } from "./announcements.repository"
import { AnnouncementsService } from "./announcements.service"

@Module({
	imports: [DatabaseModule, PublicSiteModule],
	controllers: [AnnouncementsController],
	providers: [AnnouncementsRepository, AnnouncementsService],
	exports: [AnnouncementsService],
})
export class AnnouncementsModule {}
