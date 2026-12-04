import { Module } from "@nestjs/common"

import { ContentModule } from "../content"
import { DocumentsModule } from "../documents"
import { EventsModule } from "../events/events.module"
import { GolfgeniusModule } from "../golfgenius/golfgenius.module"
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
		ContentModule,
		DocumentsModule,
		EventsModule,
		GolfgeniusModule,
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
