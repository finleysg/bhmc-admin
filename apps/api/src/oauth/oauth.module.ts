import { Module } from "@nestjs/common"

import { DatabaseModule } from "../database/database.module"

import { OAuthController, OAuthMetadataController } from "./oauth.controller"
import { OAuthRepository } from "./oauth.repository"
import { OAuthService } from "./oauth.service"

@Module({
	imports: [DatabaseModule],
	controllers: [OAuthMetadataController, OAuthController],
	providers: [OAuthRepository, OAuthService],
	exports: [OAuthService],
})
export class OAuthModule {}
