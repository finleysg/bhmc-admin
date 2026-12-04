import { eventDocumentKind } from "@repo/domain/functions"

import { eventFolderName } from "../event-documents"

describe("eventDocumentKind", () => {
	it.each([
		["2026-12-10 Teesheet.pdf", "T", "Teesheet"],
		["2026-12-10 East Flights.pdf", "L", "East Flights"],
		["12-10 Tee Times.pdf", "T", "Tee Times"],
		["2026-12-10 Results.pdf", "R", "Results"],
		["Course Map.pdf", "O", "Course Map"],
		["2026-12-10.pdf", "O", "2026-12-10"],
	])("%s is %s titled %s", (filename, documentType, title) => {
		expect(eventDocumentKind(filename)).toEqual({ documentType, title })
	})
})

describe("eventFolderName", () => {
	it("is the month and day, then the name without slashes", () => {
		expect(eventFolderName("2026-12-10", "Individual LG/LN")).toBe("12-10 Individual LG-LN")
	})
})
