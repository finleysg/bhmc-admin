import { Module } from "@nestjs/common"

import { DatabaseModule } from "../database/database.module"

import { MemberEventsController } from "./member-events.controller"
import { PublicEventsController } from "./public-events.controller"
import { PublicEventsService } from "./public-events.service"

@Module({
	imports: [DatabaseModule],
	controllers: [PublicEventsController, MemberEventsController],
	providers: [PublicEventsService],
})
export class PublicEventsModule {}
