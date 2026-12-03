import { and, desc, eq } from "drizzle-orm"

import { Inject, Injectable } from "@nestjs/common"

import { DrizzleService } from "../database/drizzle.service"
import { integrationLog } from "../database/schema/golf-genius.schema"
import { IntegrationActionName } from "@repo/domain/types"

import { IntegrationLogInsert, IntegrationLogRow } from "../database"

@Injectable()
export class IntegrationLogRepository {
	constructor(@Inject(DrizzleService) private readonly drizzle: DrizzleService) {}

	/** Log an action that finished in one step; its status comes from `isSuccessful`. */
	async createLogEntry(dto: Omit<IntegrationLogInsert, "status">): Promise<IntegrationLogRow> {
		const detailText = dto.details
			? typeof dto.details === "string"
				? dto.details
				: JSON.stringify(dto.details)
			: null

		try {
			const [result] = await this.drizzle.db.insert(integrationLog).values({
				actionName: dto.actionName,
				actionDate: new Date(dto.actionDate),
				details: detailText,
				eventId: dto.eventId,
				isSuccessful: dto.isSuccessful ? 1 : 0,
				// The column has no database default (Django drops it), so always send it.
				status: dto.isSuccessful ? "complete" : "error",
				finishedAt: new Date(dto.actionDate),
			})

			return this.findLogById(Number(result.insertId))
		} catch (error) {
			// TODO: real logging
			console.error("Full database error:", error)
			throw error
		}
	}

	async getLogsByEventId(eventId: number, actionName?: string): Promise<IntegrationLogRow[]> {
		const conditions = [eq(integrationLog.eventId, eventId)]

		if (actionName) {
			conditions.push(eq(integrationLog.actionName, actionName))
		}

		const logs = await this.drizzle.db
			.select()
			.from(integrationLog)
			.where(and(...conditions))
			.orderBy(integrationLog.actionDate)

		return logs
	}

	/** Insert a background job's row as running. */
	async createRun(
		eventId: number,
		actionName: IntegrationActionName,
		runId: string,
		progress: unknown,
	): Promise<void> {
		await this.drizzle.db.insert(integrationLog).values({
			actionName,
			actionDate: new Date(),
			eventId,
			isSuccessful: 0,
			runId,
			status: "running",
			progress,
		})
	}

	async updateRunProgress(runId: string, progress: unknown): Promise<void> {
		await this.drizzle.db
			.update(integrationLog)
			.set({ progress })
			.where(and(eq(integrationLog.runId, runId), eq(integrationLog.status, "running")))
	}

	async finishRun(
		runId: string,
		outcome: { successful: boolean; details: string; progress: unknown },
	): Promise<void> {
		await this.drizzle.db
			.update(integrationLog)
			.set({
				status: outcome.successful ? "complete" : "error",
				isSuccessful: outcome.successful ? 1 : 0,
				details: outcome.details,
				progress: outcome.progress,
				finishedAt: new Date(),
			})
			.where(eq(integrationLog.runId, runId))
	}

	async findRun(runId: string): Promise<IntegrationLogRow | null> {
		const [row] = await this.drizzle.db
			.select()
			.from(integrationLog)
			.where(eq(integrationLog.runId, runId))
		return row ?? null
	}

	async findRunningForEvent(eventId: number): Promise<IntegrationLogRow | null> {
		const [row] = await this.drizzle.db
			.select()
			.from(integrationLog)
			.where(and(eq(integrationLog.eventId, eventId), eq(integrationLog.status, "running")))
			.orderBy(desc(integrationLog.actionDate))
			.limit(1)
		return row ?? null
	}

	/** Jobs live in this process, so any row still running at startup was cut off by a restart. */
	async interruptRunning(): Promise<number> {
		const [result] = await this.drizzle.db
			.update(integrationLog)
			.set({
				status: "error",
				isSuccessful: 0,
				details: JSON.stringify({ error: "Interrupted by an API restart" }),
				finishedAt: new Date(),
			})
			.where(eq(integrationLog.status, "running"))
		return result.affectedRows
	}

	private async findLogById(id: number): Promise<IntegrationLogRow> {
		const [log] = await this.drizzle.db
			.select()
			.from(integrationLog)
			.where(eq(integrationLog.id, id))

		if (!log) {
			throw new Error(`Integration log with id ${id} not found`)
		}

		return log
	}
}
