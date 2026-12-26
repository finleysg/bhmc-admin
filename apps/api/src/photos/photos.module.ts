import { Module } from "@nestjs/common"

import { DatabaseModule } from "../database/database.module"
import { MediaModule } from "../media"
import { PublicSiteModule } from "../public-site"

import { PhotoBackfill } from "./photo-backfill"
import { PhotosController, TagsController } from "./photos.controller"
import { PhotosRepository } from "./photos.repository"
import { PhotosService } from "./photos.service"

@Module({
	imports: [DatabaseModule, MediaModule, PublicSiteModule],
	controllers: [PhotosController, TagsController],
	providers: [PhotoBackfill, PhotosRepository, PhotosService],
	exports: [PhotosService],
})
export class PhotosModule {}
