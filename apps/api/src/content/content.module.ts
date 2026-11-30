import { Module } from "@nestjs/common"

import { DatabaseModule } from "../database/database.module"
import { PublicSiteModule } from "../public-site"

import { ContactMessagesController, PageContentController } from "./content.controller"
import { ContentRepository } from "./content.repository"
import { ContentService } from "./content.service"

@Module({
	imports: [DatabaseModule, PublicSiteModule],
	controllers: [PageContentController, ContactMessagesController],
	providers: [ContentRepository, ContentService],
	exports: [ContentService],
})
export class ContentModule {}
