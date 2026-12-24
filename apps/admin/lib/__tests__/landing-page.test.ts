import type { DjangoUser } from "@repo/domain/types"

import { afterSignIn, landingPageFor } from "../landing-page"

const user = (groups: string[] = [], isSuperuser = false): DjangoUser => ({
	id: 1,
	email: "a@example.com",
	firstName: "A",
	lastName: "B",
	isActive: true,
	isStaff: false,
	isSuperuser,
	ghin: null,
	birthDate: null,
	playerId: 1,
	groups,
})

describe("landingPageFor", () => {
	it.each([
		["a superuser", user([], true), "/"],
		["a Club Admin", user(["Club Admin"]), "/club"],
		["an Event Admin", user(["Event Admin"]), "/events"],
		["a Board member", user(["Board"]), "/library"],
		["a document admin", user(["Board", "Document Admin"]), "/library"],
		["Payouts", user(["Payouts"]), "/payouts"],
		["a Starter", user(["Starter"]), "/check-in"],
		["a Board member with Payouts", user(["Board", "Payouts"]), "/"],
		["an Event and Club Admin", user(["Event Admin", "Club Admin"]), "/"],
		["a Club Admin on the board", user(["Club Admin", "Board"]), "/"],
		["someone with no role", user(["Paul Helpers"]), "/restricted"],
		["Document Admin without Board", user(["Document Admin"]), "/restricted"],
	])("sends %s to %s", (_, u, expected) => {
		expect(landingPageFor(u)).toBe(expected)
	})
})

describe("afterSignIn", () => {
	const clubAdmin = user(["Club Admin"])

	it("returns to a local deep link", () => {
		expect(afterSignIn(clubAdmin, "/club/players/4")).toBe("/club/players/4")
	})

	it.each([
		null,
		"",
		"/",
		"/sign-in",
		"/sign-in?returnUrl=/club",
		"//evil.example",
		"/\\evil.example",
		"https://evil.example",
	])("uses the landing page for returnUrl %p", (returnUrl) => {
		expect(afterSignIn(clubAdmin, returnUrl)).toBe("/club")
	})
})
