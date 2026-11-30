import {
	Body,
	Controller,
	Delete,
	Get,
	HttpCode,
	Inject,
	Param,
	ParseIntPipe,
	Patch,
	Post,
	Query,
} from "@nestjs/common"
import type { Ace, BoardMember, DamCupResult } from "@repo/domain/types"

import { Audit, type AuditContext } from "../audit"
import { ClubAdmin } from "../auth"

import { RecordsService } from "./records.service"

function seasonParam(value: string | undefined): number | undefined {
	if (value === undefined || value === "") return undefined
	const n = Number(value)
	return Number.isInteger(n) ? n : undefined
}

/** Holes in one (Club Admin). */
@Controller("aces")
@ClubAdmin()
export class AcesController {
	constructor(@Inject(RecordsService) private readonly service: RecordsService) {}

	@Get()
	list(@Query("season") season?: string): Promise<Ace[]> {
		return this.service.aces(seasonParam(season))
	}

	@Post()
	create(@Body() body: unknown, @Audit() audit: AuditContext): Promise<Ace> {
		return this.service.createAce(body ?? {}, audit)
	}

	@Patch(":id")
	update(
		@Param("id", ParseIntPipe) id: number,
		@Body() body: unknown,
		@Audit() audit: AuditContext,
	): Promise<Ace> {
		return this.service.updateAce(id, body ?? {}, audit)
	}

	@Delete(":id")
	@HttpCode(204)
	delete(@Param("id", ParseIntPipe) id: number, @Audit() audit: AuditContext): Promise<void> {
		return this.service.deleteAce(id, audit)
	}
}

/** Board members, shown on the public contact page (Club Admin). */
@Controller("board-members")
@ClubAdmin()
export class BoardMembersController {
	constructor(@Inject(RecordsService) private readonly service: RecordsService) {}

	@Get()
	list(): Promise<BoardMember[]> {
		return this.service.boardMembers()
	}

	@Post()
	create(@Body() body: unknown, @Audit() audit: AuditContext): Promise<BoardMember> {
		return this.service.createBoardMember(body ?? {}, audit)
	}

	@Patch(":id")
	update(
		@Param("id", ParseIntPipe) id: number,
		@Body() body: unknown,
		@Audit() audit: AuditContext,
	): Promise<BoardMember> {
		return this.service.updateBoardMember(id, body ?? {}, audit)
	}

	@Delete(":id")
	@HttpCode(204)
	delete(@Param("id", ParseIntPipe) id: number, @Audit() audit: AuditContext): Promise<void> {
		return this.service.deleteBoardMember(id, audit)
	}
}

/** Dam Cup results, one per season (Club Admin). */
@Controller("dam-cup")
@ClubAdmin()
export class DamCupController {
	constructor(@Inject(RecordsService) private readonly service: RecordsService) {}

	@Get()
	list(): Promise<DamCupResult[]> {
		return this.service.damCups()
	}

	@Post()
	create(@Body() body: unknown, @Audit() audit: AuditContext): Promise<DamCupResult> {
		return this.service.createDamCup(body ?? {}, audit)
	}

	@Patch(":id")
	update(
		@Param("id", ParseIntPipe) id: number,
		@Body() body: unknown,
		@Audit() audit: AuditContext,
	): Promise<DamCupResult> {
		return this.service.updateDamCup(id, body ?? {}, audit)
	}

	@Delete(":id")
	@HttpCode(204)
	delete(@Param("id", ParseIntPipe) id: number, @Audit() audit: AuditContext): Promise<void> {
		return this.service.deleteDamCup(id, audit)
	}
}
