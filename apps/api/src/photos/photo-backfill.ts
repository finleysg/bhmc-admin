import { Inject, Injectable } from "@nestjs/common"

import { MediaStorageService } from "../media"

import {
	RENDITION_CONTENT_TYPE,
	RENDITION_SIZES,
	renderRendition,
	renditionKey,
	type RenditionSize,
} from "./photo-renditions"
import { PhotosRepository } from "./photos.repository"

export interface BackfillReport {
	/** Originals whose missing renditions were made (or would be). */
	made: string[]
	/** How many originals already had every rendition. */
	complete: number
	/** Originals that could not be read or rendered, with why. */
	failed: { rawImage: string; reason: string }[]
}

/**
 * Makes the renditions of photos uploaded before the API made them. Originals are only read, and
 * renditions already stored are kept, so it can be stopped and run again.
 */
@Injectable()
export class PhotoBackfill {
	constructor(
		@Inject(PhotosRepository) private readonly repository: PhotosRepository,
		@Inject(MediaStorageService) private readonly storage: MediaStorageService,
	) {}

	async run(options: { dryRun?: boolean; log?: (line: string) => void }): Promise<BackfillReport> {
		const log = options.log ?? (() => undefined)
		const report: BackfillReport = { made: [], complete: 0, failed: [] }
		for (const rawImage of await this.repository.rawImages()) {
			try {
				const missing: RenditionSize[] = []
				for (const size of RENDITION_SIZES) {
					if (!(await this.storage.exists(renditionKey(rawImage, size)))) missing.push(size)
				}
				if (missing.length === 0) {
					report.complete++
					continue
				}
				if (!options.dryRun) {
					const image = await this.storage.read(rawImage)
					for (const size of missing) {
						await this.storage.putAt(
							renditionKey(rawImage, size),
							await renderRendition(image, size),
							RENDITION_CONTENT_TYPE,
						)
					}
				}
				report.made.push(rawImage)
				log(`${options.dryRun ? "would make" : "made"} ${missing.join(", ")}: ${rawImage}`)
			} catch (error) {
				const reason = error instanceof Error ? error.message : String(error)
				report.failed.push({ rawImage, reason })
				log(`failed ${rawImage}: ${reason}`)
			}
		}
		return report
	}
}
