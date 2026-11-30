import { Module } from "@nestjs/common"

import { DocumentsModule } from "../documents"
import { EventsModule } from "../events/events.module"
import { LibraryModule } from "../library"
import { OAuthModule } from "../oauth"
import { PhotosModule } from "../photos"
import { PublicSiteModule } from "../public-site"
import { ReadinessModule } from "../readiness"
import { RecordsModule } from "../records"
import { RegistrationModule } from "../registration/registration.module"

import { McpAuthGuard } from "./mcp-auth.guard"
import { McpController } from "./mcp.controller"
import { McpTools } from "./mcp-tools"

@Module({
	imports: [
		DocumentsModule,
		EventsModule,
		LibraryModule,
		OAuthModule,
		PhotosModule,
		PublicSiteModule,
		ReadinessModule,
		RecordsModule,
		RegistrationModule,
	],
	controllers: [McpController],
	providers: [McpAuthGuard, McpTools],
})
export class McpModule {}
