import pdfmake from "pdfmake"

import { BadRequestException, Inject, Injectable } from "@nestjs/common"
import type { PublishedDocument } from "@repo/domain/types"

import { LibraryPublishingService } from "../library/library-publishing.service"
import type { LibraryActor } from "../library/library.service"

import { CloseoutRepository } from "./closeout.repository"
import { resultsPdfDocument, resultsPdfLayout, type ResultsPdfLayout } from "./results-pdf"

// The PDF uses only the standard fonts: no font files to ship, nothing to fetch, and nothing to
// read but those fonts (pdfmake asks the local access policy for them by name).
const FONTS = {
	normal: "Helvetica",
	bold: "Helvetica-Bold",
	italics: "Helvetica-Oblique",
	bolditalics: "Helvetica-BoldOblique",
}
const STANDARD_FONTS: string[] = Object.values(FONTS)
pdfmake.setUrlAccessPolicy(() => false)
pdfmake.setLocalAccessPolicy((path) => STANDARD_FONTS.includes(path))
pdfmake.addFonts({ Helvetica: FONTS })

export interface ResultsPdf {
	filename: string
	data: Buffer
}

/**
 * The results PDF for a weeknight (individual or team), made from its imported results: a page per
 * course. Posting files it in the library under the event as its Results document, published;
 * posting again adds a new version.
 */
@Injectable()
export class ResultsPdfService {
	constructor(
		@Inject(CloseoutRepository) private readonly repository: CloseoutRepository,
		@Inject(LibraryPublishingService) private readonly publishing: LibraryPublishingService,
	) {}

	/** The layout, or why the event's results PDF has to be made by hand. */
	async layout(eventId: number): Promise<ResultsPdfLayout | { reason: string }> {
		return resultsPdfLayout(await this.repository.resultsPdfInput(eventId))
	}

	async render(eventId: number): Promise<ResultsPdf> {
		const input = await this.repository.resultsPdfInput(eventId)
		const layout = resultsPdfLayout(input)
		if ("reason" in layout) throw new BadRequestException(layout.reason)
		const data = await pdfmake.createPdf(resultsPdfDocument(layout)).getBuffer()
		return { filename: `${input.event.startDate} Results.pdf`, data }
	}

	async post(actor: LibraryActor, eventId: number): Promise<PublishedDocument> {
		return this.publishing.fileEventDocument(actor, eventId, await this.render(eventId))
	}
}
