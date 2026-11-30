import { and, asc, count, desc, eq, like, or, sql, type SQL } from "drizzle-orm"
import type { MySql2Database } from "drizzle-orm/mysql2"

import { Inject, Injectable } from "@nestjs/common"

import {
	DrizzleService,
	ace,
	boardMember,
	damCup,
	eventFee,
	feeType,
	player,
	policy,
	type AceRow,
	type BoardMemberRow,
	type DamCupRow,
	type FeeTypeRow,
	type PolicyRow,
} from "../database"
import { containing, type Paging } from "../common"

export type Tx = MySql2Database

/** One page of rows and how many rows match in all. */
export interface Rows<T> {
	rows: T[]
	total: number
}

const fullName = sql<string>`concat(${player.firstName}, ' ', ${player.lastName})`

export interface PlayerName {
	id: number
	firstName: string
	lastName: string
}

const playerName = { id: player.id, firstName: player.firstName, lastName: player.lastName }

/** Aces, board members, Dam Cup results, fee types, and policies. */
@Injectable()
export class RecordsRepository {
	constructor(@Inject(DrizzleService) private readonly drizzle: DrizzleService) {}

	async playerExists(tx: Tx, id: number): Promise<boolean> {
		const [row] = await tx.select({ id: player.id }).from(player).where(eq(player.id, id))
		return row !== undefined
	}

	// ── Aces ──

	/** Aces newest first, matching a player's name or the hole, optionally for one season. */
	async aces(
		filter: { q?: string; season?: number },
		paging: Paging,
	): Promise<Rows<{ ace: AceRow; player: PlayerName }>> {
		const where: SQL[] = []
		if (filter.season !== undefined) where.push(eq(ace.season, filter.season))
		if (filter.q)
			where.push(
				or(like(fullName, containing(filter.q)), like(ace.holeName, containing(filter.q)))!,
			)
		const rows = await this.drizzle.db
			.select({ ace, player: playerName })
			.from(ace)
			.innerJoin(player, eq(player.id, ace.playerId))
			.where(and(...where))
			.orderBy(desc(ace.season), desc(ace.shotDate), desc(ace.id))
			.limit(paging.pageSize)
			.offset(paging.offset)
		const [counted] = await this.drizzle.db
			.select({ n: count() })
			.from(ace)
			.innerJoin(player, eq(player.id, ace.playerId))
			.where(and(...where))
		return { rows, total: counted?.n ?? 0 }
	}

	async findAce(id: number): Promise<{ ace: AceRow; player: PlayerName } | undefined> {
		const [row] = await this.drizzle.db
			.select({ ace, player: playerName })
			.from(ace)
			.innerJoin(player, eq(player.id, ace.playerId))
			.where(eq(ace.id, id))
		return row
	}

	async lockAce(tx: Tx, id: number): Promise<AceRow | undefined> {
		const [row] = await tx.select().from(ace).where(eq(ace.id, id)).for("update")
		return row
	}

	async insertAce(tx: Tx, values: Omit<AceRow, "id">): Promise<number> {
		const [result] = await tx.insert(ace).values(values)
		return Number(result.insertId)
	}

	async updateAce(tx: Tx, id: number, values: Omit<AceRow, "id">): Promise<void> {
		await tx.update(ace).set(values).where(eq(ace.id, id))
	}

	async deleteAce(tx: Tx, id: number): Promise<void> {
		await tx.delete(ace).where(eq(ace.id, id))
	}

	// ── Board members ──

	/** Board members in the order they were added, matching a name or role. */
	async boardMembers(
		filter: { q?: string },
		paging: Paging,
	): Promise<Rows<{ member: BoardMemberRow; player: PlayerName }>> {
		const where = filter.q
			? or(like(fullName, containing(filter.q)), like(boardMember.role, containing(filter.q)))
			: undefined
		const rows = await this.drizzle.db
			.select({ member: boardMember, player: playerName })
			.from(boardMember)
			.innerJoin(player, eq(player.id, boardMember.playerId))
			.where(where)
			.orderBy(asc(boardMember.id))
			.limit(paging.pageSize)
			.offset(paging.offset)
		const [counted] = await this.drizzle.db
			.select({ n: count() })
			.from(boardMember)
			.innerJoin(player, eq(player.id, boardMember.playerId))
			.where(where)
		return { rows, total: counted?.n ?? 0 }
	}

	async findBoardMember(
		id: number,
	): Promise<{ member: BoardMemberRow; player: PlayerName } | undefined> {
		const [row] = await this.drizzle.db
			.select({ member: boardMember, player: playerName })
			.from(boardMember)
			.innerJoin(player, eq(player.id, boardMember.playerId))
			.where(eq(boardMember.id, id))
		return row
	}

	async lockBoardMember(tx: Tx, id: number): Promise<BoardMemberRow | undefined> {
		const [row] = await tx.select().from(boardMember).where(eq(boardMember.id, id)).for("update")
		return row
	}

	async insertBoardMember(tx: Tx, values: Omit<BoardMemberRow, "id">): Promise<number> {
		const [result] = await tx.insert(boardMember).values(values)
		return Number(result.insertId)
	}

	async updateBoardMember(tx: Tx, id: number, values: Omit<BoardMemberRow, "id">): Promise<void> {
		await tx.update(boardMember).set(values).where(eq(boardMember.id, id))
	}

	async deleteBoardMember(tx: Tx, id: number): Promise<void> {
		await tx.delete(boardMember).where(eq(boardMember.id, id))
	}

	// ── Dam Cup ──

	/** Dam Cup results newest first, matching the site or the season. */
	async damCups(filter: { q?: string }, paging: Paging): Promise<Rows<DamCupRow>> {
		const where = filter.q
			? or(
					like(damCup.site, containing(filter.q)),
					like(sql`cast(${damCup.season} as char)`, containing(filter.q)),
				)
			: undefined
		const rows = await this.drizzle.db
			.select()
			.from(damCup)
			.where(where)
			.orderBy(desc(damCup.season))
			.limit(paging.pageSize)
			.offset(paging.offset)
		const [counted] = await this.drizzle.db.select({ n: count() }).from(damCup).where(where)
		return { rows, total: counted?.n ?? 0 }
	}

	async findDamCup(id: number): Promise<DamCupRow | undefined> {
		const [row] = await this.drizzle.db.select().from(damCup).where(eq(damCup.id, id))
		return row
	}

	async findDamCupForSeason(season: number): Promise<DamCupRow | undefined> {
		const [row] = await this.drizzle.db.select().from(damCup).where(eq(damCup.season, season))
		return row
	}

	async lockDamCup(tx: Tx, id: number): Promise<DamCupRow | undefined> {
		const [row] = await tx.select().from(damCup).where(eq(damCup.id, id)).for("update")
		return row
	}

	async damCupForSeason(tx: Tx, season: number): Promise<DamCupRow | undefined> {
		const [row] = await tx.select().from(damCup).where(eq(damCup.season, season)).for("update")
		return row
	}

	async insertDamCup(tx: Tx, values: Omit<DamCupRow, "id">): Promise<number> {
		const [result] = await tx.insert(damCup).values(values)
		return Number(result.insertId)
	}

	async updateDamCup(tx: Tx, id: number, values: Omit<DamCupRow, "id">): Promise<void> {
		await tx.update(damCup).set(values).where(eq(damCup.id, id))
	}

	async deleteDamCup(tx: Tx, id: number): Promise<void> {
		await tx.delete(damCup).where(eq(damCup.id, id))
	}

	// ── Fee types ──

	/** Fee types by name with their event fee counts, matching a name or code. */
	async feeTypes(
		filter: { q?: string; payout?: string; restriction?: string },
		paging: Paging,
	): Promise<Rows<{ feeType: FeeTypeRow; eventFees: number }>> {
		const where: SQL[] = []
		if (filter.q)
			where.push(
				or(like(feeType.name, containing(filter.q)), like(feeType.code, containing(filter.q)))!,
			)
		if (filter.payout) where.push(eq(feeType.payout, filter.payout))
		if (filter.restriction) where.push(eq(feeType.restriction, filter.restriction))
		const rows = await this.drizzle.db
			.select({ feeType, eventFees: count(eventFee.id) })
			.from(feeType)
			.leftJoin(eventFee, eq(eventFee.feeTypeId, feeType.id))
			.where(and(...where))
			.groupBy(feeType.id)
			.orderBy(asc(feeType.name))
			.limit(paging.pageSize)
			.offset(paging.offset)
		const [counted] = await this.drizzle.db
			.select({ n: count() })
			.from(feeType)
			.where(and(...where))
		return {
			rows: rows.map((r) => ({ feeType: r.feeType, eventFees: Number(r.eventFees) })),
			total: counted?.n ?? 0,
		}
	}

	async findFeeType(id: number): Promise<{ feeType: FeeTypeRow; eventFees: number } | undefined> {
		const [row] = await this.drizzle.db
			.select({ feeType, eventFees: count(eventFee.id) })
			.from(feeType)
			.leftJoin(eventFee, eq(eventFee.feeTypeId, feeType.id))
			.where(eq(feeType.id, id))
			.groupBy(feeType.id)
		return row ? { feeType: row.feeType, eventFees: Number(row.eventFees) } : undefined
	}

	/** Every fee type, by name, for select inputs. */
	async feeTypeChoices(): Promise<{ id: number; name: string }[]> {
		return this.drizzle.db
			.select({ id: feeType.id, name: feeType.name })
			.from(feeType)
			.orderBy(asc(feeType.name))
	}

	async lockFeeType(tx: Tx, id: number): Promise<FeeTypeRow | undefined> {
		const [row] = await tx.select().from(feeType).where(eq(feeType.id, id)).for("update")
		return row
	}

	async feeTypeNamed(tx: Tx, name: string): Promise<FeeTypeRow | undefined> {
		const [row] = await tx.select().from(feeType).where(eq(feeType.name, name))
		return row
	}

	async feeTypeUses(tx: Tx, id: number): Promise<number> {
		const [row] = await tx.select({ n: count() }).from(eventFee).where(eq(eventFee.feeTypeId, id))
		return row?.n ?? 0
	}

	async insertFeeType(tx: Tx, values: Omit<FeeTypeRow, "id">): Promise<number> {
		const [result] = await tx.insert(feeType).values(values)
		return Number(result.insertId)
	}

	async updateFeeType(tx: Tx, id: number, values: Omit<FeeTypeRow, "id">): Promise<void> {
		await tx.update(feeType).set(values).where(eq(feeType.id, id))
	}

	async deleteFeeType(tx: Tx, id: number): Promise<void> {
		await tx.delete(feeType).where(eq(feeType.id, id))
	}

	// ── Policies ──

	/** Policies by tab, then in the order they were added, matching a title or text. */
	async policies(filter: { q?: string; type?: string }, paging: Paging): Promise<Rows<PolicyRow>> {
		const where: SQL[] = []
		if (filter.type) where.push(eq(policy.policyType, filter.type))
		if (filter.q)
			where.push(
				or(
					like(policy.title, containing(filter.q)),
					like(policy.description, containing(filter.q)),
				)!,
			)
		const rows = await this.drizzle.db
			.select()
			.from(policy)
			.where(and(...where))
			.orderBy(asc(policy.policyType), asc(policy.id))
			.limit(paging.pageSize)
			.offset(paging.offset)
		const [counted] = await this.drizzle.db
			.select({ n: count() })
			.from(policy)
			.where(and(...where))
		return { rows, total: counted?.n ?? 0 }
	}

	async policy(id: number): Promise<PolicyRow | undefined> {
		const [row] = await this.drizzle.db.select().from(policy).where(eq(policy.id, id))
		return row
	}

	async lockPolicy(tx: Tx, id: number): Promise<PolicyRow | undefined> {
		const [row] = await tx.select().from(policy).where(eq(policy.id, id)).for("update")
		return row
	}

	async insertPolicy(tx: Tx, values: Omit<PolicyRow, "id">): Promise<number> {
		const [result] = await tx.insert(policy).values(values)
		return Number(result.insertId)
	}

	async updatePolicy(tx: Tx, id: number, values: Omit<PolicyRow, "id">): Promise<void> {
		await tx.update(policy).set(values).where(eq(policy.id, id))
	}

	async deletePolicy(tx: Tx, id: number): Promise<void> {
		await tx.delete(policy).where(eq(policy.id, id))
	}
}
