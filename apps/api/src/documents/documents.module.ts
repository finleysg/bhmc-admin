import { Module } from "@nestjs/common"

import { DatabaseModule } from "../database/database.module"
import { MediaModule } from "../media"
import { PublicSiteModule } from "../public-site"

import { ClubDocumentsController, DocumentsController } from "./documents.controller"
import { DocumentsRepository } from "./documents.repository"
import { DocumentsService } from "./documents.service"

@Module({
	imports: [DatabaseModule, MediaModule, PublicSiteModule],
	controllers: [DocumentsController, ClubDocumentsController],
	providers: [DocumentsRepository, DocumentsService],
	exports: [DocumentsService],
})
export class DocumentsModule {}
