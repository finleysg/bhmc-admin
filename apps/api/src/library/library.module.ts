import { Module } from "@nestjs/common"
import { ConfigModule } from "@nestjs/config"

import { DatabaseModule } from "../database/database.module"

import { libraryValidationSchema } from "./config/library.validation"
import { LibraryController } from "./library.controller"
import { LibraryImporter } from "./library-import"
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
	],
	controllers: [LibraryController],
	providers: [LibraryImporter, LibraryRepository, LibraryService, LibraryStorageService],
	exports: [LibraryImporter, LibraryService],
})
export class LibraryModule {}
