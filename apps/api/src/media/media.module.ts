import { Module } from "@nestjs/common"
import { ConfigModule } from "@nestjs/config"

import { mediaValidationSchema } from "./config/media.validation"
import { MediaStorageService } from "./media-storage.service"

@Module({
	imports: [
		ConfigModule.forRoot({
			validationSchema: mediaValidationSchema,
			validationOptions: { allowUnknown: true },
		}),
	],
	providers: [MediaStorageService],
	exports: [MediaStorageService],
})
export class MediaModule {}
