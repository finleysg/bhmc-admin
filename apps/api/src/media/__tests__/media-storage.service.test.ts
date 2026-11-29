import { MEDIA_KEY_MAX_LENGTH, mediaKey, validMediaName } from "../media-storage.service"

describe("validMediaName", () => {
	it("cleans a name as Django's storage does", () => {
		expect(validMediaName("2026 Results (final).pdf")).toBe("2026_Results_final.pdf")
		expect(validMediaName("C:\\docs\\bylaws.pdf")).toBe("bylaws.pdf")
		expect(validMediaName("???")).toBe("file")
	})
})

describe("mediaKey", () => {
	it("stores a file under its folder and season", () => {
		expect(mediaKey("documents", 2026, "results.pdf")).toBe("documents/2026/results.pdf")
		expect(mediaKey("photos", 0, "me.jpg", "_ab12cd34")).toBe("photos/0/me_ab12cd34.jpg")
	})

	it("shortens a long name so the key fits its column, keeping the extension", () => {
		const key = mediaKey("documents", 2026, `${"a".repeat(90)}.pdf`)

		expect(key).toHaveLength(MEDIA_KEY_MAX_LENGTH)
		expect(key).toMatch(/^documents\/2026\/a+\.pdf$/)
	})

	it("keeps room for a collision suffix", () => {
		const key = mediaKey("documents", 2026, `${"a".repeat(90)}.pdf`, "_ab12cd34")

		expect(key).toHaveLength(MEDIA_KEY_MAX_LENGTH)
		expect(key.endsWith("_ab12cd34.pdf")).toBe(true)
	})

	it("cuts a pathological extension too", () => {
		expect(mediaKey("photos", 2026, `x.${"j".repeat(200)}`).length).toBeLessThanOrEqual(
			MEDIA_KEY_MAX_LENGTH,
		)
	})
})
