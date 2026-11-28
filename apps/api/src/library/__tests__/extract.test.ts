import { Workbook } from "exceljs"

import { cleanText, extractText } from "../extract"

/** A one-page PDF with a text layer, built by hand so the test needs no fixture file. */
function pdfWith(text: string): Buffer {
	const stream = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`
	const objects = [
		"<< /Type /Catalog /Pages 2 0 R >>",
		"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
		"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
		`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
		"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
	]
	let body = "%PDF-1.4\n"
	const offsets: number[] = []
	objects.forEach((obj, i) => {
		offsets.push(body.length)
		body += `${i + 1} 0 obj\n${obj}\nendobj\n`
	})
	const xref = body.length
	body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
	for (const offset of offsets) body += `${String(offset).padStart(10, "0")} 00000 n \n`
	body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
	return Buffer.from(body, "latin1")
}

describe("extractText", () => {
	it("extracts the text layer of a PDF", async () => {
		expect(await extractText(pdfWith("Quarterly budget review"), "pdf")).toContain(
			"Quarterly budget review",
		)
	})

	it("extracts every sheet of a workbook", async () => {
		const workbook = new Workbook()
		workbook.addWorksheet("Budget").addRow(["Greens fees", 1200])
		const data = Buffer.from(await workbook.xlsx.writeBuffer())

		const text = await extractText(data, "xlsx")

		expect(text).toContain("Budget")
		expect(text).toContain("Greens fees 1200")
	})

	it("reads CSV as text, falling back to Windows-1252", async () => {
		expect(await extractText(Buffer.from("name,amount\nCafé,12\n", "latin1"), "csv")).toBe(
			"name,amount\nCafé,12",
		)
	})

	it("stores no text for formats without a text layer", async () => {
		expect(await extractText(Buffer.from([0xff, 0xd8, 0xff]), "jpg")).toBeNull()
	})

	it("rejects when the parser fails", async () => {
		await expect(extractText(Buffer.from("not a zip"), "docx")).rejects.toThrow()
	})

	it("kills the worker when it passes the time limit", async () => {
		await expect(extractText(pdfWith("slow"), "pdf", { timeoutMs: 1 })).rejects.toThrow(/timed out/)
	})
})

describe("cleanText", () => {
	it("collapses whitespace, drops NULs, and truncates", () => {
		expect(cleanText("a\u0000  b\r\n\n\n c")).toBe("a b\nc")
		expect(cleanText("x".repeat(1_000_010))).toHaveLength(1_000_000)
	})
})
