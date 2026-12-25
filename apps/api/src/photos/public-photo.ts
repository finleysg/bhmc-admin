import type { PhotoRow } from "../database"
import type { MediaStorageService } from "../media"

import { renditionKey } from "./photo-renditions"

/** A photo as the public site shows it. */
export function toPublicPhoto(row: PhotoRow, media: MediaStorageService) {
	return {
		id: row.id,
		year: row.year,
		caption: row.caption,
		mobile_url: media.url(renditionKey(row.rawImage, "mobile")),
		web_url: media.url(renditionKey(row.rawImage, "web")),
		image_url: media.url(row.rawImage),
	}
}
