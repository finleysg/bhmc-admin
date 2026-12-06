import { forwardRef, Module } from "@nestjs/common"

import { CoursesModule } from "../courses/courses.module"
import { DatabaseModule } from "../database/database.module"
import { EventsModule } from "../events/events.module"
import { MailModule } from "../mail/mail.module"
import { PublicSiteModule } from "../public-site"
import { StripeModule } from "../stripe/stripe.module"
import {
	AdminRegistrationController,
	RegistrationLiveController,
	UserRegistrationController,
	RegistrationCleanupCron,
	StalePaymentCron,
	ChangeLogRepository,
	PaymentsRepository,
	RegistrationRepository,
	ChangeLogService,
	PaymentsService,
	RegistrationService,
	AdminRegistrationService,
	UserPaymentsController,
	RegistrationBroadcastService,
	RegistrationDataService,
	RefundService,
	PlayerService,
	CleanupService,
	EventRosterService,
	StalePaymentService,
	InspectorController,
	InspectorRepository,
	InspectorService,
	EventPlayerNotifier,
	EventPlayerRepository,
	EventPlayerService,
	EventPlayersController,
	MemberGroupController,
} from "./"
import { PlayersController } from "./controllers/players.controller"

@Module({
	imports: [
		CoursesModule,
		DatabaseModule,
		EventsModule,
		MailModule,
		PublicSiteModule,
		forwardRef(() => StripeModule),
	],
	controllers: [
		EventPlayersController,
		MemberGroupController,
		AdminRegistrationController,
		InspectorController,
		PlayersController,
		RegistrationLiveController,
		UserPaymentsController,
		UserRegistrationController,
	],
	providers: [
		EventPlayerNotifier,
		EventPlayerRepository,
		EventPlayerService,
		AdminRegistrationService,
		ChangeLogRepository,
		ChangeLogService,
		CleanupService,
		EventRosterService,
		InspectorRepository,
		InspectorService,
		PaymentsRepository,
		PaymentsService,
		PlayerService,
		RefundService,
		RegistrationBroadcastService,
		RegistrationCleanupCron,
		RegistrationDataService,
		RegistrationRepository,
		RegistrationService,
		StalePaymentCron,
		StalePaymentService,
	],
	exports: [
		EventPlayerService,
		AdminRegistrationService,
		ChangeLogRepository,
		ChangeLogService,
		CleanupService,
		EventRosterService,
		InspectorService,
		PaymentsService,
		PlayerService,
		RefundService,
		RegistrationBroadcastService,
		RegistrationService,
	],
})
export class RegistrationModule {}
