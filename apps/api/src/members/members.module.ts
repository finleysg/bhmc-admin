import { Module } from "@nestjs/common"

import { DatabaseModule } from "../database/database.module"
import { MediaModule } from "../media"
import { RegistrationModule } from "../registration/registration.module"

import { MembersController } from "./members.controller"
import { MembersService } from "./members.service"

@Module({
	imports: [DatabaseModule, MediaModule, RegistrationModule],
	controllers: [MembersController],
	providers: [MembersService],
})
export class MembersModule {}
