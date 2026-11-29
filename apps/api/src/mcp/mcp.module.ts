import { Module } from "@nestjs/common"

import { EventsModule } from "../events/events.module"
import { LibraryModule } from "../library"
import { OAuthModule } from "../oauth"
import { PublicSiteModule } from "../public-site"
import { ReadinessModule } from "../readiness"
import { RegistrationModule } from "../registration/registration.module"

import { McpAuthGuard } from "./mcp-auth.guard"
import { McpController } from "./mcp.controller"
import { McpTools } from "./mcp-tools"

@Module({
	imports: [
		EventsModule,
		LibraryModule,
		OAuthModule,
		PublicSiteModule,
		ReadinessModule,
		RegistrationModule,
	],
	controllers: [McpController],
	providers: [McpAuthGuard, McpTools],
})
export class McpModule {}
