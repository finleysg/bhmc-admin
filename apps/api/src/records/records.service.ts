import {
	BadRequestException,
	ConflictException,
	Inject,
	Injectable,
	NotFoundException,
} from "@nestjs/common"
import type { Ace, BoardMember, DamCupResult, Page } from "@repo/domain/types"
import { z } from "zod"

import { AuditService, cleared, type AuditContext } from "../audit"
import { parseBody, toPage, type Paging } from "../common"
import { DrizzleService, type AceRow, type BoardMemberRow, type DamCupRow } from "../database"
import { PublicSiteService } from "../public-site"

import { RecordsRepository, type PlayerName, type Tx } from "./records.repository"

const id = z.number().int().positive()
const season = z.number().int().min(1900).max(2100)
/** Dam Cup points: whole and half points, below 100 (decimal(3,1)). */
const points = z.number().min(0).max(99.5).multipleOf(0.5)

const aceFields = z.object({
	season,
	holeName: z.string().trim().min(1).max(30),
	playerId: id,
	shotDate: z.iso.date().nullable().default(null),
})
const aceUpdate = z.object({
	season: season.optional(),
	holeName: z.string().trim().min(1).max(30).optional(),
	playerId: id.optional(),
	shotDate: z.iso.date().nullable().optional(),
})

const boardFields = z.object({
	playerId: id,
	role: z.string().trim().min(1).max(40),
	termExpires: season,
})
const boardUpdate = z.object({
	playerId: id.optional(),
	role: z.string().trim().min(1).max(40).optional(),
	termExpires: season.optional(),
})

const damCupFields = z.object({
	season,
	goodGuys: points,
	badGuys: points,
	site: z.string().trim().min(1).max(30),
})
const damCupUpdate = z.object({
	season: season.optional(),
	goodGuys: points.optional(),
	badGuys: points.optional(),
	site: z.string().trim().min(1).max(30).optional(),
})

const toPlayer = (p: PlayerName) => ({ id: p.id, firstName: p.firstName, lastName: p.lastName })

/** The audited fields of an ace (everything but its id). */
const aceValues = (row: AceRow) => ({
	season: row.season,
	holeName: row.holeName,
	playerId: row.playerId,
	shotDate: row.shotDate,
})

/** The audited fields of a board member (everything but its id). */
const boardValues = (row: BoardMemberRow) => ({
	playerId: row.playerId,
	role: row.role,
	termExpires: row.termExpires,
})

/** Stored as decimal strings ("26.5"); audited and returned as numbers. */
const damCupValues = (row: {
	season: number
	goodGuys: string | number
	badGuys: string | number
	site: string
}) => ({
	season: row.season,
	goodGuys: Number(row.goodGuys),
	badGuys: Number(row.badGuys),
	site: row.site,
})

const toAce = ({ ace, player }: { ace: AceRow; player: PlayerName }): Ace => ({
	id: ace.id,
	season: ace.season,
	holeName: ace.holeName,
	player: toPlayer(player),
	shotDate: ace.shotDate,
})

const toBoardMember = ({
	member,
	player,
}: {
	member: BoardMemberRow
	player: PlayerName
}): BoardMember => ({
	id: member.id,
	player: toPlayer(player),
	role: member.role,
	termExpires: member.termExpires,
})

const toDamCup = (row: DamCupRow): DamCupResult => ({ id: row.id, ...damCupValues(row) })

/**
 * Club records moved here from Django (admin modernization slice 9): aces, board members,
 * and Dam Cup results. Every write is audited and clears the public site's cached copy.
 */
@Injectable()
export class RecordsService {
	constructor(
		@Inject(DrizzleService) private readonly drizzle: DrizzleService,
		@Inject(RecordsRepository) private readonly repository: RecordsRepository,
		@Inject(AuditService) private readonly audit: AuditService,
		@Inject(PublicSiteService) private readonly publicSite: PublicSiteService,
	) {}

	private async requirePlayer(tx: Tx, playerId: number): Promise<void> {
		if (!(await this.repository.playerExists(tx, playerId))) {
			throw new BadRequestException(`Player ${playerId} does not exist`)
		}
	}

	// ── Aces ──

	async aces(filter: { q?: string; season?: number }, paging: Paging): Promise<Page<Ace>> {
		const { rows, total } = await this.repository.aces(filter, paging)
		return toPage(rows.map(toAce), total, paging)
	}

	async ace(aceId: number): Promise<Ace> {
		const found = await this.repository.findAce(aceId)
		if (!found) throw new NotFoundException(`Ace ${aceId} not found`)
		return toAce(found)
	}

	async createAce(body: unknown, context: AuditContext): Promise<Ace> {
		const values = parseBody(aceFields, body)
		const aceId = await this.drizzle.db.transaction(async (tx) => {
			await this.requirePlayer(tx, values.playerId)
			const aceId = await this.repository.insertAce(tx, values)
			await this.audit.record(tx, context, {
				operation: "ace.create",
				entityType: "ace",
				entityId: aceId,
				before: {},
				after: values,
			})
			return aceId
		})
		await this.publicSite.revalidate(["aces"])
		return this.ace(aceId)
	}

	async updateAce(aceId: number, body: unknown, context: AuditContext): Promise<Ace> {
		const changes = parseBody(aceUpdate, body)
		const wrote = await this.drizzle.db.transaction(async (tx) => {
			const row = await this.repository.lockAce(tx, aceId)
			if (!row) throw new NotFoundException(`Ace ${aceId} not found`)
			const before = aceValues(row)
			const after = { ...before, ...changes }
			if (changes.playerId !== undefined) await this.requirePlayer(tx, changes.playerId)
			const wrote = await this.audit.record(tx, context, {
				operation: "ace.update",
				entityType: "ace",
				entityId: aceId,
				before,
				after,
			})
			if (wrote) await this.repository.updateAce(tx, aceId, after)
			return wrote
		})
		if (wrote) await this.publicSite.revalidate(["aces"])
		return this.ace(aceId)
	}

	async deleteAce(aceId: number, context: AuditContext): Promise<void> {
		await this.drizzle.db.transaction(async (tx) => {
			const row = await this.repository.lockAce(tx, aceId)
			if (!row) throw new NotFoundException(`Ace ${aceId} not found`)
			const before = aceValues(row)
			await this.repository.deleteAce(tx, aceId)
			await this.audit.record(tx, context, {
				operation: "ace.delete",
				entityType: "ace",
				entityId: aceId,
				before,
				after: cleared(before),
			})
		})
		await this.publicSite.revalidate(["aces"])
	}

	// ── Board members ──

	async boardMembers(filter: { q?: string }, paging: Paging): Promise<Page<BoardMember>> {
		const { rows, total } = await this.repository.boardMembers(filter, paging)
		return toPage(rows.map(toBoardMember), total, paging)
	}

	async boardMember(memberId: number): Promise<BoardMember> {
		const found = await this.repository.findBoardMember(memberId)
		if (!found) throw new NotFoundException(`Board member ${memberId} not found`)
		return toBoardMember(found)
	}

	async createBoardMember(body: unknown, context: AuditContext): Promise<BoardMember> {
		const values = parseBody(boardFields, body)
		const memberId = await this.drizzle.db.transaction(async (tx) => {
			await this.requirePlayer(tx, values.playerId)
			const memberId = await this.repository.insertBoardMember(tx, values)
			await this.audit.record(tx, context, {
				operation: "board-member.create",
				entityType: "board_member",
				entityId: memberId,
				before: {},
				after: values,
			})
			return memberId
		})
		await this.publicSite.revalidate(["board"])
		return this.boardMember(memberId)
	}

	async updateBoardMember(
		memberId: number,
		body: unknown,
		context: AuditContext,
	): Promise<BoardMember> {
		const changes = parseBody(boardUpdate, body)
		const wrote = await this.drizzle.db.transaction(async (tx) => {
			const row = await this.repository.lockBoardMember(tx, memberId)
			if (!row) throw new NotFoundException(`Board member ${memberId} not found`)
			const before = boardValues(row)
			const after = { ...before, ...changes }
			if (changes.playerId !== undefined) await this.requirePlayer(tx, changes.playerId)
			const wrote = await this.audit.record(tx, context, {
				operation: "board-member.update",
				entityType: "board_member",
				entityId: memberId,
				before,
				after,
			})
			if (wrote) await this.repository.updateBoardMember(tx, memberId, after)
			return wrote
		})
		if (wrote) await this.publicSite.revalidate(["board"])
		return this.boardMember(memberId)
	}

	async deleteBoardMember(memberId: number, context: AuditContext): Promise<void> {
		await this.drizzle.db.transaction(async (tx) => {
			const row = await this.repository.lockBoardMember(tx, memberId)
			if (!row) throw new NotFoundException(`Board member ${memberId} not found`)
			const before = boardValues(row)
			await this.repository.deleteBoardMember(tx, memberId)
			await this.audit.record(tx, context, {
				operation: "board-member.delete",
				entityType: "board_member",
				entityId: memberId,
				before,
				after: cleared(before),
			})
		})
		await this.publicSite.revalidate(["board"])
	}

	// ── Dam Cup ──

	async damCups(filter: { q?: string }, paging: Paging): Promise<Page<DamCupResult>> {
		const { rows, total } = await this.repository.damCups(filter, paging)
		return toPage(rows.map(toDamCup), total, paging)
	}

	async damCup(damCupId: number): Promise<DamCupResult> {
		const found = await this.repository.findDamCup(damCupId)
		if (!found) throw new NotFoundException(`Dam Cup result ${damCupId} not found`)
		return toDamCup(found)
	}

	/** A season's result, or null when it has none. */
	async damCupForSeason(season: number): Promise<DamCupResult | null> {
		const found = await this.repository.findDamCupForSeason(season)
		return found ? toDamCup(found) : null
	}

	async createDamCup(body: unknown, context: AuditContext): Promise<DamCupResult> {
		const values = parseBody(damCupFields, body)
		const damCupId = await this.drizzle.db.transaction(async (tx) => {
			if (await this.repository.damCupForSeason(tx, values.season)) {
				throw new ConflictException(`${values.season} already has a Dam Cup result`)
			}
			const damCupId = await this.repository.insertDamCup(tx, {
				...values,
				goodGuys: values.goodGuys.toFixed(1),
				badGuys: values.badGuys.toFixed(1),
			})
			await this.audit.record(tx, context, {
				operation: "dam-cup.create",
				entityType: "dam_cup",
				entityId: damCupId,
				before: {},
				after: values,
			})
			return damCupId
		})
		await this.publicSite.revalidate(["dam-cup"])
		return this.damCup(damCupId)
	}

	async updateDamCup(
		damCupId: number,
		body: unknown,
		context: AuditContext,
	): Promise<DamCupResult> {
		const changes = parseBody(damCupUpdate, body)
		const wrote = await this.drizzle.db.transaction(async (tx) => {
			const row = await this.repository.lockDamCup(tx, damCupId)
			if (!row) throw new NotFoundException(`Dam Cup result ${damCupId} not found`)
			const before = damCupValues(row)
			const after = { ...before, ...changes }
			if (after.season !== before.season) {
				const other = await this.repository.damCupForSeason(tx, after.season)
				if (other) throw new ConflictException(`${after.season} already has a Dam Cup result`)
			}
			const wrote = await this.audit.record(tx, context, {
				operation: "dam-cup.update",
				entityType: "dam_cup",
				entityId: damCupId,
				before,
				after,
			})
			if (wrote) {
				await this.repository.updateDamCup(tx, damCupId, {
					...after,
					goodGuys: after.goodGuys.toFixed(1),
					badGuys: after.badGuys.toFixed(1),
				})
			}
			return wrote
		})
		if (wrote) await this.publicSite.revalidate(["dam-cup"])
		return this.damCup(damCupId)
	}

	async deleteDamCup(damCupId: number, context: AuditContext): Promise<void> {
		await this.drizzle.db.transaction(async (tx) => {
			const row = await this.repository.lockDamCup(tx, damCupId)
			if (!row) throw new NotFoundException(`Dam Cup result ${damCupId} not found`)
			const before = damCupValues(row)
			await this.repository.deleteDamCup(tx, damCupId)
			await this.audit.record(tx, context, {
				operation: "dam-cup.delete",
				entityType: "dam_cup",
				entityId: damCupId,
				before,
				after: cleared(before),
			})
		})
		await this.publicSite.revalidate(["dam-cup"])
	}
}
