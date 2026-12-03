import { Module } from "@nestjs/common"
import { ConfigModule } from "@nestjs/config"

import { DatabaseModule } from "../database/database.module"
import { PublicSiteModule } from "../public-site"

import { libraryValidationSchema } from "./config/library.validation"
import { LibraryController } from "./library.controller"
import { LibraryImporter } from "./library-import"
import { EventDocumentsController, PublicLibraryController } from "./library-publishing.controller"
import { LibraryPublishingService } from "./library-publishing.service"
import { LibraryRepository } from "./library.repository"
import { LibraryService } from "./library.service"
import { LibraryStorageService } from "./library-storage.service"

@Module({
	imports: [
		ConfigModule.forRoot({
			validationSchema: libraryValidationSchema,
			validationOptions: { allowUnknown: true },
		}),
		DatabaseModule,
		PublicSiteModule,
	],
	controllers: [LibraryController, PublicLibraryController, EventDocumentsController],
	providers: [
		LibraryImporter,
		LibraryRepository,
		LibraryService,
		LibraryStorageService,
		LibraryPublishingService,
	],
	exports: [LibraryImporter, LibraryService, LibraryPublishingService],
})
export class LibraryModule {}
