import { readdir, stat } from "node:fs/promises"
import { basename, extname, join } from "node:path"

import { eventDocumentKind } from "@repo/domain/functions"
import type {
	EventPreparation,
	IntegrationLog,
	PublishedDocument,
	RosterSyncPreview,
} from "@repo/domain/types"

import type { CommandContext } from "./commands"
import { CliError } from "./errors"

/** A tee sheet and a flights report per division, at most (the API's limit). */
const MAX_DOCUMENTS = 12
const MAX_FILE_BYTES = 50 * 1024 * 1024
const POLL_MS = 1500

export function eventIdOf(value: string): number {
	const n = Number(value)
	if (!Number.isInteger(n) || n <= 0) throw new CliError(`Not an event id: ${value}`)
	return n
}

/** Pre-event preparation: the checklist and Ready to Play findings. */
export function prepStatus(ctx: CommandContext, eventId: string, options: { live?: boolean }) {
	const id = eventIdOf(eventId)
	return ctx.api.get<EventPreparation>(
		`/events/${id}/preparation${options.live ? "?live=true" : ""}`,
	)
}

/** Links the event to Golf Genius by date and syncs its rounds, tournaments, and courses. */
export async function ggSyncEvent(
	ctx: CommandContext,
	eventId: string,
	options: { apply?: boolean },
) {
	const id = eventIdOf(eventId)
	if (!options.apply) {
		const prep = await ctx.api.get<EventPreparation>(`/events/${id}/preparation`)
		return {
			dryRun: true,
			wouldSync:
				"Find the Golf Genius event on this event's date, link it, and sync its rounds, tournaments, and courses.",
			now: prep.steps.find((s) => s.key === "link")?.detail,
		}
	}
	return ctx.api.request("POST", `/golfgenius/events/${id}/sync-event`)
}

/** Reads a run, and with `wait` keeps reading until it finishes. */
export async function ggRun(ctx: CommandContext, runId: string, options: { wait?: boolean }) {
	if (!/^[0-9a-f-]{36}$/i.test(runId)) throw new CliError(`Not a run id: ${runId}`)
	let run = await ctx.api.get<IntegrationLog>(`/golfgenius/runs/${runId}`)
	while (options.wait && run.status === "running") {
		await new Promise((resolve) => setTimeout(resolve, POLL_MS))
		run = await ctx.api.get<IntegrationLog>(`/golfgenius/runs/${runId}`)
	}
	let result: unknown = run.details
	try {
		result = run.details ? (JSON.parse(run.details) as unknown) : null
	} catch {
		// Not JSON; show it as it is.
	}
	return {
		runId: run.runId,
		action: run.actionName,
		status: run.status,
		progress: run.progress,
		finishedAt: run.finishedAt,
		result,
	}
}

export async function startJob(
	ctx: CommandContext,
	eventId: number,
	job: string,
	body: unknown,
	wait: boolean | undefined,
) {
	const { runId } = await ctx.api.request<{ runId: string }>(
		"POST",
		`/golfgenius/events/${eventId}/jobs/${job}`,
		body,
	)
	return wait ? ggRun(ctx, runId, { wait }) : { runId }
}

/**
 * Sync Roster. The dry run prints the plan (adds, updates with the fields that change, removals)
 * and its planId; --apply needs that planId, so nothing is sent that wasn't previewed.
 */
export async function ggRoster(
	ctx: CommandContext,
	eventId: string,
	options: { apply?: boolean; plan?: string; wait?: boolean },
) {
	const id = eventIdOf(eventId)
	if (!options.apply) {
		const preview = await ctx.api.request<RosterSyncPreview>(
			"POST",
			`/golfgenius/events/${id}/roster/preview`,
		)
		return { dryRun: true, ...preview }
	}
	if (!options.plan) {
		throw new CliError("Run without --apply first, then apply with --plan <planId> from its output")
	}
	return startJob(ctx, id, "export-roster", { planId: options.plan }, options.wait)
}

/** Import Tee Sheet: replaces the event's imported groups with Golf Genius's tee sheet. */
export async function ggTeesheet(
	ctx: CommandContext,
	eventId: string,
	options: { apply?: boolean; wait?: boolean },
) {
	const id = eventIdOf(eventId)
	if (!options.apply) {
		const prep = await ctx.api.get<EventPreparation>(`/events/${id}/preparation`)
		const step = prep.steps.find((s) => s.key === "import-teesheet")
		return {
			dryRun: true,
			wouldImport: "Replace the event's imported groups with Golf Genius's current tee sheet.",
			now: step?.detail,
			lastImported: step?.doneAt ?? null,
		}
	}
	return startJob(ctx, id, "import-teesheet", undefined, options.wait)
}

/** The PDFs to post: the files given, and the PDFs in any folder given. */
async function documentFiles(paths: string[]): Promise<string[]> {
	const files: string[] = []
	for (const path of paths) {
		const info = await stat(path).catch(() => null)
		if (!info) throw new CliError(`No such file or folder: ${path}`)
		if (info.isDirectory()) {
			const names = (await readdir(path)).filter((n) => extname(n).toLowerCase() === ".pdf")
			files.push(...names.sort().map((n) => join(path, n)))
		} else {
			files.push(path)
		}
	}
	if (files.length === 0) throw new CliError("No PDFs found")
	if (files.length > MAX_DOCUMENTS) {
		throw new CliError(`At most ${MAX_DOCUMENTS} files at once (found ${files.length})`)
	}
	for (const file of files) {
		if ((await stat(file)).size > MAX_FILE_BYTES) throw new CliError(`${file} is over 50 MB`)
	}
	return files
}

/**
 * Posts an event's Golf Genius reports (tee sheet, flights) from files or a folder: each is filed
 * in the document library under the event and published. The dry run shows how each would be
 * filed; the same file name again adds a new version.
 */
export async function documentsPost(
	ctx: CommandContext,
	eventId: string,
	paths: string[],
	options: { apply?: boolean },
) {
	const id = eventIdOf(eventId)
	const files = await documentFiles(paths)
	if (!options.apply) {
		return {
			dryRun: true,
			eventId: id,
			wouldPost: files.map((file) => ({
				file: basename(file),
				...eventDocumentKind(basename(file)),
			})),
		}
	}
	return ctx.api.uploadFiles<{ filename: string; document?: PublishedDocument; error?: string }[]>(
		`/events/${id}/documents/files`,
		"files",
		files.map((path) => ({ path, contentType: "application/pdf" })),
	)
}
