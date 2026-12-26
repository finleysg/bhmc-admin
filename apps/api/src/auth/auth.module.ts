import { Global, Module } from "@nestjs/common"

import { DatabaseModule } from "../database/database.module"
import { MailModule } from "../mail/mail.module"

import { AccountsController } from "./accounts.controller"
import { AccountsService } from "./accounts.service"
import { AuthUserRepository } from "./auth-user.repository"
import { DjangoAuthService } from "./django-auth.service"
import { MeController } from "./me.controller"
import { PlayerRolesController } from "./player-roles.controller"
import { PlayerRolesRepository } from "./player-roles.repository"
import { PlayerRolesService } from "./player-roles.service"
import { SignInAttempts } from "./sign-in-attempts"

@Global()
@Module({
	imports: [DatabaseModule, MailModule],
	controllers: [AccountsController, MeController, PlayerRolesController],
	providers: [
		AccountsService,
		SignInAttempts,
		DjangoAuthService,
		AuthUserRepository,
		PlayerRolesRepository,
		PlayerRolesService,
	],
	exports: [DjangoAuthService, AuthUserRepository, SignInAttempts],
})
export class AuthModule {}
