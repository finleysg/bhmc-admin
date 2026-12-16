import { Module } from "@nestjs/common"
import { ConfigModule } from "@nestjs/config"
import { ThrottlerModule } from "@nestjs/throttler"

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
		// Only the contact form uses it: 5 messages an hour per IP. There is no global guard.
		ThrottlerModule.forRoot([{ ttl: 60 * 60 * 1000, limit: 5 }]),
	],
	controllers: [PageContentController, ContactMessagesController, PublicContactController],
	providers: [ContentRepository, ContentService, TurnstileService],
	exports: [ContentService],
})
export class ContentModule {}
