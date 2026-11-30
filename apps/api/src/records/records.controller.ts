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
import type {
	Ace,
	BoardMember,
	Choice,
	DamCupResult,
	FeeTypeUsage,
	Page,
	Policy,
} from "@repo/domain/types"

import { Audit, type AuditContext } from "../audit"
import { ClubAdmin, EventAdmin } from "../auth"
import { parsePaging, searchTerm } from "../common"

import { FeeTypesService } from "./fee-types.service"
import { PoliciesService } from "./policies.service"
import { RecordsService } from "./records.service"

/** The query every list endpoint takes (ADR 0008), plus its own filters. */
type ListQuery = { q?: string; page?: string; pageSize?: string } & Record<
	string,
	string | undefined
>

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
	list(@Query() query: ListQuery): Promise<Page<Ace>> {
		return this.service.aces(
			{ q: searchTerm(query.q), season: seasonParam(query.season) },
			parsePaging(query),
		)
	}

	@Get(":id")
	get(@Param("id", ParseIntPipe) id: number): Promise<Ace> {
		return this.service.ace(id)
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
	list(@Query() query: ListQuery): Promise<Page<BoardMember>> {
		return this.service.boardMembers({ q: searchTerm(query.q) }, parsePaging(query))
	}

	@Get(":id")
	get(@Param("id", ParseIntPipe) id: number): Promise<BoardMember> {
		return this.service.boardMember(id)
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
	list(@Query() query: ListQuery): Promise<Page<DamCupResult>> {
		return this.service.damCups({ q: searchTerm(query.q) }, parsePaging(query))
	}

	@Get(":id")
	get(@Param("id", ParseIntPipe) id: number): Promise<DamCupResult> {
		return this.service.damCup(id)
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

/** Fee types: the kinds of event fee (Event Admin). Only unused fee types can be deleted. */
@Controller("fee-types")
@EventAdmin()
export class FeeTypesController {
	constructor(@Inject(FeeTypesService) private readonly service: FeeTypesService) {}

	@Get()
	list(@Query() query: ListQuery): Promise<Page<FeeTypeUsage>> {
		return this.service.list(
			{
				q: searchTerm(query.q),
				payout: searchTerm(query.payout),
				restriction: searchTerm(query.restriction),
			},
			parsePaging(query),
		)
	}

	/** Every fee type, for select inputs (event fees, season fee changes). */
	@Get("choices")
	choices(): Promise<Choice[]> {
		return this.service.choices()
	}

	@Get(":id")
	get(@Param("id", ParseIntPipe) id: number): Promise<FeeTypeUsage> {
		return this.service.get(id)
	}

	@Post()
	create(@Body() body: unknown, @Audit() audit: AuditContext): Promise<FeeTypeUsage> {
		return this.service.create(body ?? {}, audit)
	}

	@Patch(":id")
	update(
		@Param("id", ParseIntPipe) id: number,
		@Body() body: unknown,
		@Audit() audit: AuditContext,
	): Promise<FeeTypeUsage> {
		return this.service.update(id, body ?? {}, audit)
	}

	@Delete(":id")
	@HttpCode(204)
	delete(@Param("id", ParseIntPipe) id: number, @Audit() audit: AuditContext): Promise<void> {
		return this.service.delete(id, audit)
	}
}

/** Policies, local rules, and FAQs on the public policies page (Club Admin). */
@Controller("policies")
@ClubAdmin()
export class PoliciesController {
	constructor(@Inject(PoliciesService) private readonly service: PoliciesService) {}

	@Get()
	list(@Query() query: ListQuery): Promise<Page<Policy>> {
		return this.service.list(
			{ q: searchTerm(query.q), type: searchTerm(query.type) },
			parsePaging(query),
		)
	}

	@Get(":id")
	get(@Param("id", ParseIntPipe) id: number): Promise<Policy> {
		return this.service.get(id)
	}

	@Post()
	create(@Body() body: unknown, @Audit() audit: AuditContext): Promise<Policy> {
		return this.service.create(body ?? {}, audit)
	}

	@Patch(":id")
	update(
		@Param("id", ParseIntPipe) id: number,
		@Body() body: unknown,
		@Audit() audit: AuditContext,
	): Promise<Policy> {
		return this.service.update(id, body ?? {}, audit)
	}

	@Delete(":id")
	@HttpCode(204)
	delete(@Param("id", ParseIntPipe) id: number, @Audit() audit: AuditContext): Promise<void> {
		return this.service.delete(id, audit)
	}
}
