import * as path from "node:path"
import { Worker } from "node:worker_threads"

/** Formats with a text layer we index. Others (images, PowerPoint, legacy Office) match by name. */
export const EXTRACTABLE = new Set(["pdf", "docx", "xlsx", "txt", "csv", "md"])

/** Stored text is cut at about 1 MB, which leaves MEDIUMTEXT plenty of room. */
export const MAX_TEXT_CHARS = 1_000_000

export interface ExtractOptions {
	timeoutMs?: number
	maxMemoryMb?: number
}

/** Collapses runs of spaces and blank lines, drops NULs, and truncates. */
export function cleanText(text: string): string {
	return text
		.replace(/\u0000/g, "")
		.replace(/[ \t\f\v\r]+/g, " ")
		.replace(/ *\n\s*/g, "\n")
		.trim()
		.slice(0, MAX_TEXT_CHARS)
}

/** The compiled worker in production; the TypeScript source (loaded through tsx) in dev and tests. */
function workerFile(): { file: string; execArgv: string[] } {
	const ext = path.extname(__filename)
	const file = path.join(__dirname, `extract-worker${ext}`)
	return { file, execArgv: ext === ".ts" ? ["--import", "tsx"] : [] }
}

/**
 * Extracts searchable text in a worker thread that is killed when it passes the time or
 * memory limit (pdf parsing can hang). Resolves null for formats without text, and rejects
 * when extraction fails.
 */
export function extractText(
	data: Buffer,
	ext: string,
	{ timeoutMs = 30_000, maxMemoryMb = 512 }: ExtractOptions = {},
): Promise<string | null> {
	if (!EXTRACTABLE.has(ext)) return Promise.resolve(null)
	const { file, execArgv } = workerFile()

	return new Promise((resolve, reject) => {
		const worker = new Worker(file, {
			workerData: { data: new Uint8Array(data), ext },
			execArgv,
			resourceLimits: { maxOldGenerationSizeMb: maxMemoryMb },
		})
		let settled = false
		const finish = (fn: () => void) => {
			if (settled) return
			settled = true
			clearTimeout(timer)
			void worker.terminate()
			fn()
		}
		const timer = setTimeout(
			() => finish(() => reject(new Error(`Text extraction timed out after ${timeoutMs} ms`))),
			timeoutMs,
		)
		worker.on("message", (message: { text?: string | null; error?: string }) => {
			if (message.error !== undefined) finish(() => reject(new Error(message.error)))
			else finish(() => resolve(message.text == null ? null : cleanText(message.text)))
		})
		worker.on("error", (error: Error) => finish(() => reject(error)))
		worker.on("exit", (code) =>
			finish(() => reject(new Error(`Text extraction worker exited with code ${code}`))),
		)
	})
}
