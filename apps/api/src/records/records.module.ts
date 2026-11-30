import { Module } from "@nestjs/common"

import { DatabaseModule } from "../database/database.module"
import { PublicSiteModule } from "../public-site"

import { FeeTypesService } from "./fee-types.service"
import { PoliciesService } from "./policies.service"
import {
	AcesController,
	BoardMembersController,
	DamCupController,
	FeeTypesController,
	PoliciesController,
} from "./records.controller"
import { RecordsRepository } from "./records.repository"
import { RecordsService } from "./records.service"

@Module({
	imports: [DatabaseModule, PublicSiteModule],
	controllers: [
		AcesController,
		BoardMembersController,
		DamCupController,
		FeeTypesController,
		PoliciesController,
	],
	providers: [FeeTypesService, PoliciesService, RecordsRepository, RecordsService],
	exports: [FeeTypesService, PoliciesService, RecordsService],
})
export class RecordsModule {}
