import { Module } from "@nestjs/common"

import { DatabaseModule } from "../database/database.module"
import { PublicSiteModule } from "../public-site"
import { CourseRecordsService } from "./course-records.service"
import { CoursesController } from "./courses.controller"
import { CoursesRepository } from "./courses.repository"
import { CoursesService } from "./courses.service"

@Module({
	imports: [DatabaseModule, PublicSiteModule],
	controllers: [CoursesController],
	providers: [CourseRecordsService, CoursesRepository, CoursesService],
	exports: [CoursesService],
})
export class CoursesModule {}
