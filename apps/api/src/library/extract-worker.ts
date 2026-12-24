/**
 * Runs in a worker thread (see extract.ts), so a parser that hangs or eats memory can be
 * killed without taking the API down. Posts { text } or { error }. Each file gets a new worker,
 * so a parser is imported only for the format that needs it.
 */
import { parentPort, workerData } from "node:worker_threads"

export interface ExtractRequest {
	data: Uint8Array
	ext: string
}

/** UTF-8 if it decodes cleanly, otherwise Windows-1252 (common for CSV exports). */
function decodeText(data: Uint8Array): string {
	try {
		return new TextDecoder("utf-8", { fatal: true }).decode(data)
	} catch {
		return new TextDecoder("windows-1252").decode(data)
	}
}

async function extractPdf(data: Uint8Array): Promise<string> {
	// unpdf is ESM-only; Node16 module output keeps this import() as a real dynamic import.
	const { extractText, getDocumentProxy } = await import("unpdf")
	const pdf = await getDocumentProxy(data)
	const { text } = await extractText(pdf, { mergePages: true })
	return text
}

async function extractXlsx(data: Uint8Array): Promise<string> {
	const { default: exceljs } = await import("exceljs")
	const workbook = new exceljs.Workbook()
	await workbook.xlsx.load(Buffer.from(data) as unknown as ArrayBuffer)
	const lines: string[] = []
	workbook.eachSheet((sheet) => {
		lines.push(sheet.name)
		sheet.eachRow((row) => {
			const cells: string[] = []
			row.eachCell((cell) => {
				const text = cell.text?.trim()
				if (text) cells.push(text)
			})
			if (cells.length > 0) lines.push(cells.join(" "))
		})
	})
	return lines.join("\n")
}

export async function extract({ data, ext }: ExtractRequest): Promise<string | null> {
	switch (ext) {
		case "pdf":
			return extractPdf(data)
		case "docx": {
			const { default: mammoth } = await import("mammoth")
			return (await mammoth.extractRawText({ buffer: Buffer.from(data) })).value
		}
		case "xlsx":
			return extractXlsx(data)
		case "txt":
		case "csv":
		case "md":
			return decodeText(data)
		default:
			return null
	}
}

if (parentPort) {
	const port = parentPort
	extract(workerData as ExtractRequest).then(
		(text) => port.postMessage({ text }),
		(error: unknown) => port.postMessage({ error: String(error) }),
	)
}
