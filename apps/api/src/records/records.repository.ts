import { asc, desc, eq } from "drizzle-orm"
import type { MySql2Database } from "drizzle-orm/mysql2"

import { Inject, Injectable } from "@nestjs/common"

import {
	DrizzleService,
	ace,
	boardMember,
	damCup,
	player,
	type AceRow,
	type BoardMemberRow,
	type DamCupRow,
} from "../database"

export type Tx = MySql2Database

export interface PlayerName {
	id: number
	firstName: string
	lastName: string
}

const playerName = { id: player.id, firstName: player.firstName, lastName: player.lastName }

/** Aces, board members, and Dam Cup results. */
@Injectable()
export class RecordsRepository {
	constructor(@Inject(DrizzleService) private readonly drizzle: DrizzleService) {}

	async playerExists(tx: Tx, id: number): Promise<boolean> {
		const [row] = await tx.select({ id: player.id }).from(player).where(eq(player.id, id))
		return row !== undefined
	}

	// ── Aces ──

	async aces(season?: number): Promise<{ ace: AceRow; player: PlayerName }[]> {
		return this.drizzle.db
			.select({ ace, player: playerName })
			.from(ace)
			.innerJoin(player, eq(player.id, ace.playerId))
			.where(season === undefined ? undefined : eq(ace.season, season))
			.orderBy(desc(ace.season), desc(ace.shotDate), asc(ace.id))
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

	async boardMembers(): Promise<{ member: BoardMemberRow; player: PlayerName }[]> {
		return this.drizzle.db
			.select({ member: boardMember, player: playerName })
			.from(boardMember)
			.innerJoin(player, eq(player.id, boardMember.playerId))
			.orderBy(asc(boardMember.id))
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

	async damCups(): Promise<DamCupRow[]> {
		return this.drizzle.db.select().from(damCup).orderBy(desc(damCup.season))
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
}
