import { Module } from "@nestjs/common"
import { ConfigModule } from "@nestjs/config"

import { DatabaseModule } from "../database/database.module"
import { MailModule } from "../mail/mail.module"
import { PublicSiteModule } from "../public-site"

import { contentValidationSchema } from "./config/content.validation"
import {
	ContactMessagesController,
	PageContentController,
	PublicContactController,
} from "./content.controller"
import { ContentRepository } from "./content.repository"
import { ContentService } from "./content.service"
import { TurnstileService } from "./turnstile.service"

@Module({
	imports: [
		ConfigModule.forRoot({
			validationSchema: contentValidationSchema,
			validationOptions: { allowUnknown: true },
		}),
		DatabaseModule,
		MailModule,
		PublicSiteModule,
	],
	controllers: [PageContentController, ContactMessagesController, PublicContactController],
	providers: [ContentRepository, ContentService, TurnstileService],
	exports: [ContentService],
})
export class ContentModule {}
