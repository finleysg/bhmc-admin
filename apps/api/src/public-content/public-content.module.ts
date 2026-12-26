import { Module } from "@nestjs/common"

import { DatabaseModule } from "../database/database.module"
import { MediaModule } from "../media"

import { PublicContentController } from "./public-content.controller"
import { PublicContentService } from "./public-content.service"

@Module({
	imports: [DatabaseModule, MediaModule],
	controllers: [PublicContentController],
	providers: [PublicContentService],
})
export class PublicContentModule {}
