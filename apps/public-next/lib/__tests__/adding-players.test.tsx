/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import React from "react"

import { useRegistration } from "../registration/registration-context"
import { RegistrationProvider } from "../registration/registration-provider"
import type { ServerRegistration, ServerRegistrationSlot } from "../registration/types"
import type { ClubEventDetail } from "../types"

const mockReplace = jest.fn()
const mockRouter = { replace: mockReplace, push: jest.fn() }
const mockSearchParams = new URLSearchParams()
jest.mock("next/navigation", () => ({
	useRouter: () => mockRouter,
	usePathname: () => "/event",
	useSearchParams: () => mockSearchParams,
}))

const mockToastError = jest.fn()
jest.mock("sonner", () => ({ toast: { error: (msg: string) => void mockToastError(msg) } }))

const mockAuth = { user: { id: 1, playerId: 1 } }
jest.mock("../auth-context", () => ({ useAuth: () => mockAuth }))
jest.mock("../hooks/use-registration-sse", () => ({
	useRegistrationSSE: () => ({ connected: false }),
}))
jest.mock("../hooks/use-my-player", () => ({
	useMyPlayer: () => ({ data: { id: 1, is_member: true } }),
}))
jest.mock("../hooks/use-my-friends", () => ({ useAddFriend: () => ({ mutate: jest.fn() }) }))
jest.mock("../../app/event/[eventDate]/[eventName]/components/friend-picker", () => ({
	FriendPicker: () => null,
}))
jest.mock("../../app/event/[eventDate]/[eventName]/components/player-picker", () => ({
	PlayerPicker: () => null,
}))

const clubEvent = {
	id: 5,
	name: "Weeknight",
	start_date: "2026-03-01",
	event_type: "N",
	can_choose: false,
	registration_type: "M",
	season: 2026,
	minimum_signup_group_size: 1,
	maximum_signup_group_size: 4,
	signup_start: null,
	signup_end: null,
	priority_signup_start: null,
	sessions: [],
	fees: [
		{
			id: 10,
			event: 5,
			amount: "5.00",
			is_required: true,
			display_order: 1,
			override_amount: null,
			override_restriction: null,
			fee_type: { id: 1, name: "Event Fee", code: "EF", restriction: "" },
		},
	],
} as unknown as ClubEventDetail

const slot = (id: number, playerId: number, status: string): ServerRegistrationSlot => ({
	id,
	eventId: 5,
	registrationId: 42,
	holeId: null,
	player: {
		id: playerId,
		firstName: "Player",
		lastName: `${playerId}`,
		email: null,
		ghin: null,
		birthDate: null,
		phoneNumber: null,
		tee: null,
		isMember: true,
		lastSeason: null,
	},
	startingOrder: 0,
	slot: id,
	status,
	fees: [],
})

const group = (secondsLeft: number, added: number[]): ServerRegistration => ({
	id: 42,
	eventId: 5,
	courseId: null,
	signedUpBy: "Player 1",
	expires: new Date(Date.now() + secondsLeft * 1000).toISOString(),
	notes: null,
	createdDate: "2026-03-01T00:00:00",
	slots: [slot(1, 1, "R"), ...added.map((id) => slot(id, id, "P"))],
})

const respond = (status: number, body: unknown) =>
	Promise.resolve({
		ok: status < 400,
		status,
		json: () => Promise.resolve(body),
		text: () => Promise.resolve(JSON.stringify(body)),
	})

let added: ServerRegistration
let releaseStatus = 200
const mockFetch = jest.fn<Promise<unknown>, [url: string, options?: RequestInit]>((url) => {
	if (url.endsWith("/add-players")) return respond(200, added)
	if (url.endsWith("/release-players")) return respond(releaseStatus, { message: "In flight" })
	if (url === "/api/payments") return respond(200, { id: 77, details: [] })
	return respond(200, {})
})

let context: ReturnType<typeof useRegistration>
function Capture() {
	context = useRegistration()
	return null
}

/** The register page, as a member lands on it after picking players to add to their group. */
async function addPlayers(...playerIds: number[]) {
	const { default: RegisterPage } =
		await import("@/app/event/[eventDate]/[eventName]/register/page")
	function Page() {
		return useRegistration().mode === "idle" && !mounted ? null : <RegisterPage />
	}
	let mounted = false
	render(
		<QueryClientProvider client={new QueryClient()}>
			<RegistrationProvider clubEvent={clubEvent}>
				<Capture />
				<Page />
			</RegistrationProvider>
		</QueryClientProvider>,
	)
	await act(() => context.editRegistration(42, playerIds))
	mounted = true
}

const calls = (path: string) => mockFetch.mock.calls.filter(([url]) => url.endsWith(path))

beforeEach(() => {
	jest.clearAllMocks()
	releaseStatus = 200
	added = group(300, [2])
	global.fetch = mockFetch as unknown as typeof fetch
})

test("shows the time left, and Cancel releases the added players", async () => {
	await addPlayers(2)
	expect(screen.getByText(/Time remaining/)).toBeTruthy()

	fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
	expect(screen.getByText(/remove the players you added/)).toBeTruthy()
	fireEvent.click(screen.getByRole("button", { name: "Confirm" }))

	await waitFor(() => expect(mockReplace).toHaveBeenCalled())
	const [[url, options]] = calls("/release-players")
	expect(url).toBe("/api/registration/42/release-players")
	expect(JSON.parse(options!.body as string)).toEqual({ players: [{ id: 2 }] })
	expect(context.registration).toBeNull()
	// Losing the registration doesn't start a new sign-up.
	expect(calls("/api/registration")).toHaveLength(0)
})

test("releases the added players when time runs out", async () => {
	added = group(0, [2])
	await addPlayers(2)

	await waitFor(() =>
		expect(mockToastError).toHaveBeenCalledWith(expect.stringContaining("Time ran out")),
	)
	expect(calls("/release-players")).toHaveLength(1)
	expect(calls("/cancel")).toHaveLength(0)
	expect(context.registration).toBeNull()
})

test("stays put when the API refuses because paying has started", async () => {
	releaseStatus = 409
	await addPlayers(2)

	const cancelled = await act(() => context.cancelRegistration("user", "edit"))

	expect(cancelled).toBe(false)
	expect(mockToastError).toHaveBeenCalledWith("In flight")
	expect(context.registration).not.toBeNull()
})

test("pays for players added earlier and still held together with the new ones", async () => {
	await addPlayers(2)
	await act(() => context.savePayment())
	expect(context.payment?.id).toBe(77)

	added = group(300, [2, 3])
	await act(() => context.editRegistration(42, [3]))

	expect(context.payment?.id).toBe(77)
	expect(context.payment?.details.map((d) => d.registrationSlotId)).toEqual([2, 3])
})

test("discarding other changes to a group releases nobody", async () => {
	await addPlayers(2)
	act(() => context.startEditRegistration(added))

	await act(() => context.cancelRegistration("user", "edit"))

	expect(calls("/release-players")).toHaveLength(0)
	expect(context.registration).toBeNull()
})
