import sharp from "sharp"

/** The smaller JPEG copies of a photo that pages show instead of the original. */
const RENDITIONS = {
	mobile: { maxPixels: 900, quality: 80 },
	web: { maxPixels: 1600, quality: 90 },
} as const

export type RenditionSize = keyof typeof RENDITIONS

export const RENDITION_SIZES = Object.keys(RENDITIONS) as RenditionSize[]

export const RENDITION_CONTENT_TYPE = "image/jpeg"

/**
 * Where a photo's rendition is stored, worked out from the original's key so no column holds it:
 * photos/2027/opener.png is at photos/renditions/2027/opener.png/mobile.jpg.
 */
export function renditionKey(rawImage: string, size: RenditionSize): string {
	return `photos/renditions/${rawImage.replace(/^photos\//, "")}/${size}.jpg`
}

/**
 * Makes one rendition: upright, fitted within its size (a smaller photo is not enlarged), on
 * white where the original is transparent. Colors are converted to sRGB, and the original's
 * metadata (such as where it was taken) is left out. Throws if the image is damaged.
 */
export function renderRendition(image: Buffer, size: RenditionSize): Promise<Buffer> {
	const { maxPixels, quality } = RENDITIONS[size]
	return sharp(image, { failOn: "error" })
		.autoOrient()
		.resize(maxPixels, maxPixels, { fit: "inside", withoutEnlargement: true })
		.flatten({ background: "white" })
		.jpeg({ quality })
		.toBuffer()
}
