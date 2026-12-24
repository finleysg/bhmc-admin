import { Module } from "@nestjs/common"

import { DirectPaymentsModule } from "../direct-payments"
import { CloseoutModule } from "../closeout"
import { ContentModule } from "../content"
import { DocumentsModule } from "../documents"
import { EventsModule } from "../events/events.module"
import { GolfgeniusModule } from "../golfgenius/golfgenius.module"
import { LibraryModule } from "../library"
import { OAuthModule } from "../oauth"
import { PayoutsModule } from "../payouts"
import { PhotosModule } from "../photos"
import { PublicSiteModule } from "../public-site"
import { ReadinessModule } from "../readiness"
import { RecordsModule } from "../records"
import { RegistrationModule } from "../registration/registration.module"
import { ReportsModule } from "../reports"

import { McpAuthGuard } from "./mcp-auth.guard"
import { McpController } from "./mcp.controller"
import { McpTools } from "./mcp-tools"

@Module({
	imports: [
		DirectPaymentsModule,
		CloseoutModule,
		ContentModule,
		DocumentsModule,
		EventsModule,
		GolfgeniusModule,
		LibraryModule,
		OAuthModule,
		PayoutsModule,
		PhotosModule,
		PublicSiteModule,
		ReadinessModule,
		RecordsModule,
		RegistrationModule,
		ReportsModule,
	],
	controllers: [McpController],
	providers: [McpAuthGuard, McpTools],
})
export class McpModule {}
