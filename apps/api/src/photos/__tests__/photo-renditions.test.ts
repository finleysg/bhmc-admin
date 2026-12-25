import sharp from "sharp"

import { renderRendition, renditionKey } from "../photo-renditions"

function picture(width: number, height: number, alpha = 1) {
	return sharp({
		create: { width, height, channels: 4, background: { r: 0, g: 128, b: 0, alpha } },
	})
}

describe("renditionKey", () => {
	it("is worked out from the original's key", () => {
		expect(renditionKey("photos/2027/opener.png", "mobile")).toBe(
			"photos/renditions/2027/opener.png/mobile.jpg",
		)
		expect(renditionKey("photos/0/me.jpg", "web")).toBe("photos/renditions/0/me.jpg/web.jpg")
	})
})

describe("renderRendition", () => {
	it("fits a photo within each size", async () => {
		const original = await picture(3000, 2000).jpeg().toBuffer()

		const mobile = await sharp(await renderRendition(original, "mobile")).metadata()
		const web = await sharp(await renderRendition(original, "web")).metadata()

		expect(mobile).toMatchObject({ format: "jpeg", width: 900, height: 600 })
		expect(web).toMatchObject({ format: "jpeg", width: 1600, height: 1067 })
	})

	it("does not enlarge a smaller photo", async () => {
		const original = await picture(300, 200).png().toBuffer()

		const mobile = await sharp(await renderRendition(original, "mobile")).metadata()

		expect(mobile).toMatchObject({ format: "jpeg", width: 300, height: 200 })
	})

	it("turns a sideways phone photo upright and drops its metadata", async () => {
		const original = await picture(2000, 1000).withMetadata({ orientation: 6 }).jpeg().toBuffer()

		const mobile = await sharp(await renderRendition(original, "mobile")).metadata()

		expect(mobile).toMatchObject({ width: 450, height: 900 })
		expect(mobile.orientation).toBeUndefined()
		expect(mobile.exif).toBeUndefined()
	})

	it("puts a transparent photo on white", async () => {
		const original = await picture(10, 10, 0).png().toBuffer()

		const { channels } = await sharp(await renderRendition(original, "web")).stats()

		expect(channels.map((c) => c.min)).toEqual([255, 255, 255])
	})

	it("refuses a photo cut short", async () => {
		const original = await sharp({
			create: {
				width: 2000,
				height: 2000,
				channels: 3,
				background: "white",
				noise: { type: "gaussian", mean: 128, sigma: 30 },
			},
		})
			.jpeg()
			.toBuffer()

		await expect(
			renderRendition(original.subarray(0, original.length / 2), "mobile"),
		).rejects.toThrow()
	})
})
