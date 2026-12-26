import { Module } from "@nestjs/common"
import { APP_FILTER, APP_GUARD } from "@nestjs/core"
import { ScheduleModule } from "@nestjs/schedule"
import { ThrottlerModule } from "@nestjs/throttler"

import { AlertsModule } from "./alerts"
import { AnnouncementsModule } from "./announcements/announcements.module"
import { AuditModule } from "./audit"
import { AuthModule, JwtAuthGuard } from "./auth"
import { CoreModule } from "./core/core.module"
import { DatabaseExceptionFilter } from "./database/database-exception.filter"
import { DatabaseModule } from "./database/database.module"
import { ContentModule } from "./content"
import { DocumentsModule } from "./documents"
import { EventsModule } from "./events/events.module"
import { GolfgeniusModule } from "./golfgenius/golfgenius.module"
import { HealthModule } from "./health/health.module"
import { LibraryModule } from "./library"
import { MailModule } from "./mail/mail.module"
import { McpModule } from "./mcp/mcp.module"
import { OAuthModule } from "./oauth"
import { PayoutsModule } from "./payouts"
import { MembersModule } from "./members"
import { PhotosModule } from "./photos"
import { PostHogModule } from "./posthog"
import { PublicContentModule } from "./public-content"
import { PublicEventsModule } from "./public-events"
import { ReadinessModule } from "./readiness"
import { DirectPaymentsModule } from "./direct-payments"
import { CloseoutModule } from "./closeout"
import { RecordsModule } from "./records"
import { RegistrationModule } from "./registration/registration.module"
import { ReportsModule } from "./reports/reports.module"
import { SettingsModule } from "./settings"
import { StripeModule } from "./stripe/stripe.module"

@Module({
	imports: [
		PostHogModule,
		AlertsModule,
		ScheduleModule.forRoot(),
		// 5 requests an hour per IP and route, on the public routes that send email: the contact
		// form, sign-up, and password reset requests. There is no global guard.
		ThrottlerModule.forRoot([{ ttl: 60 * 60 * 1000, limit: 5 }]),
		AnnouncementsModule,
		AuditModule,
		AuthModule,
		CoreModule,
		DatabaseModule,
		ContentModule,
		DocumentsModule,
		EventsModule,
		GolfgeniusModule,
		HealthModule,
		LibraryModule,
		MailModule,
		McpModule,
		OAuthModule,
		PayoutsModule,
		MembersModule,
		PhotosModule,
		PublicContentModule,
		PublicEventsModule,
		ReadinessModule,
		DirectPaymentsModule,
		CloseoutModule,
		RecordsModule,
		RegistrationModule,
		ReportsModule,
		SettingsModule,
		StripeModule,
	],
	providers: [
		{
			provide: APP_GUARD,
			useClass: JwtAuthGuard,
		},
		{
			provide: APP_FILTER,
			useClass: DatabaseExceptionFilter,
		},
	],
})
export class AppModule {}
