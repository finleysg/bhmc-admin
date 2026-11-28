import { checkFileType } from "../file-types"

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])
const zipWith = (entry: string) =>
	Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(26), Buffer.from(entry)])

describe("checkFileType", () => {
	it.each([
		["minutes.pdf", Buffer.from("%PDF-1.7\n..."), "application/pdf"],
		["photo.PNG", PNG, "image/png"],
		["photo.jpeg", Buffer.from([0xff, 0xd8, 0xff, 0xe0]), "image/jpeg"],
		["anim.gif", Buffer.from("GIF89a..."), "image/gif"],
		["pic.webp", Buffer.from("RIFF\0\0\0\0WEBPVP8 "), "image/webp"],
		[
			"bylaws.docx",
			zipWith("word/document.xml"),
			"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
		],
		[
			"budget.xlsx",
			zipWith("xl/workbook.xml"),
			"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
		],
		[
			"old.doc",
			Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
			"application/msword",
		],
		["notes.md", Buffer.from("# Notes"), "text/markdown"],
		["dues.csv", Buffer.from("name,amount\nCaf\xe9,1", "latin1"), "text/csv"],
	])("accepts %s as %s", (name, data, contentType) => {
		expect(checkFileType(name, data)).toEqual({
			ok: true,
			type: { ext: name.split(".").pop()!.toLowerCase(), contentType },
		})
	})

	it.each([
		["logo.svg", Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"), /not allowed/],
		["page.html", Buffer.from("<html></html>"), /not allowed/],
		["script", Buffer.from("x"), /not allowed/],
		["photo.png", Buffer.from("<html><script>alert(1)</script></html>"), /not a valid .png/],
		["photo.jpg", Buffer.from("<svg onload=alert(1)>"), /not a valid .jpg/],
		["minutes.pdf", PNG, /not a valid .pdf/],
		["bylaws.docx", zipWith("xl/workbook.xml"), /not a valid .docx/],
		["notes.txt", Buffer.from([0x41, 0x00, 0x42]), /not a valid .txt/],
		["empty.pdf", Buffer.alloc(0), /empty/],
	])("refuses %s", (name, data, reason) => {
		const result = checkFileType(name, data)
		expect(result.ok).toBe(false)
		expect(!result.ok && result.reason).toMatch(reason)
	})
})
