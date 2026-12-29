import { getAge, getFullName, isValidBirthDate, reachesAgeInYear } from "../functions/player"
import { Player } from "../types"

describe("getFullName", () => {
	it("returns full name when both names present", () => {
		const player = { firstName: "John", lastName: "Doe" } as Player
		expect(getFullName(player)).toBe("John Doe")
	})

	it("returns last name only when first is missing", () => {
		const player = { lastName: "Doe" } as Player
		expect(getFullName(player)).toBe("Doe")
	})

	it("returns first name only when last is missing", () => {
		const player = { firstName: "John" } as Player
		expect(getFullName(player)).toBe("John")
	})

	it("returns empty string when both names missing", () => {
		const player = {} as Player
		expect(getFullName(player)).toBe("")
	})

	it("trims whitespace from names", () => {
		const player = { firstName: " John ", lastName: " Doe " } as Player
		expect(getFullName(player)).toBe("John Doe")
	})
})

describe("getAge", () => {
	const today = new Date(Date.UTC(2023, 5, 15))

	it("calculates age correctly", () => {
		const player = { birthDate: "1990-06-15" } as Player
		const result = getAge(player, today)
		expect(result.age).toBe(33)
		expect(result.eventAge).toBe(33)
		expect(result.calendarAge).toBe(33)
	})

	it("calculates event age with reference date", () => {
		const player = { birthDate: "1990-01-01" } as Player
		const referenceDate = new Date(Date.UTC(2022, 11, 31))
		const result = getAge(player, today, referenceDate)
		expect(result.age).toBe(33)
		expect(result.eventAge).toBe(32)
		expect(result.calendarAge).toBe(32) // calendarAge uses ref year (2022), not today's year
	})

	it("returns n/a for invalid birth date", () => {
		const player = { birthDate: "invalid" } as Player
		const result = getAge(player, today)
		expect(result).toEqual({ age: "n/a", eventAge: "n/a", calendarAge: "n/a" })
	})

	it("returns n/a for null birth date", () => {
		const player = { birthDate: null } as Player
		const result = getAge(player, today)
		expect(result).toEqual({ age: "n/a", eventAge: "n/a", calendarAge: "n/a" })
	})

	it("returns n/a for future birth date", () => {
		const player = { birthDate: "2024-01-01" } as Player
		const result = getAge(player, today)
		expect(result).toEqual({ age: "n/a", eventAge: "n/a", calendarAge: "n/a" })
	})

	it("calculates calendar age at end of year", () => {
		const player = { birthDate: "1990-07-01" } as Player
		const referenceDate = new Date(Date.UTC(2023, 0, 15))
		const result = getAge(player, today, referenceDate)
		expect(result.calendarAge).toBe(33) // End of 2023 is 33rd year
	})
})

describe("isValidBirthDate", () => {
	const today = new Date(Date.UTC(2027, 0, 15))

	it.each(["1965-04-12", "2017-01-15", "1916-01-16"])("accepts %s", (value) => {
		expect(isValidBirthDate(value, today)).toBe(true)
	})

	it.each([
		["missing", null],
		["blank", ""],
		["not a date", "abc"],
		["an impossible date", "1965-13-40"],
		["in the future", "2065-04-12"],
		["this year", "2027-01-02"],
		["a two-digit year", "0065-04-12"],
	])("rejects a date that is %s", (_, value) => {
		expect(isValidBirthDate(value, today)).toBe(false)
	})
})

describe("reachesAgeInYear", () => {
	it("counts a birthday on any day of the year", () => {
		expect(reachesAgeInYear("2009-01-01", 18, 2027)).toBe(true)
		expect(reachesAgeInYear("2009-12-31", 18, 2027)).toBe(true)
		expect(reachesAgeInYear("2010-01-01", 18, 2027)).toBe(false)
	})
})
